"""Guarda no banco os postes e o traçado da rede que vêm nos KMLs, à parte da Base de Dados.

Uso: python ferramentas/importar_kml.py ARQUIVO.zip [--banco dados/planejamento.db] [--gravar]

O zip tem um KML por alimentador (PIN-7.kml, TOR-6.kml...); os terminados em hífen (TRA-.kml) são as subestações.
Sem --gravar, só mostra os números. pole_positions posiciona as ordens sem latitude e longitude; network_feeders desenha
a rede nos mapas. As duas tabelas são trocadas inteiras a cada carga.
"""
import argparse
import json
import re
import sqlite3
import zipfile
from collections import defaultdict
from contextlib import closing
from math import hypot
from pathlib import Path
from statistics import median

LITORAL = (-32.5, -28.5, -52.0, -49.0)  # sul, norte, oeste, leste
REPETIDO = 0.001  # graus (cerca de 100 m): o mesmo número mais longe que isso é poste diferente
FASES = {'REDE TRIFASICA': 'tri', 'REDE BIFASICA': 'bi', 'REDE MONOFASICA': 'mono'}
EQUIPAMENTOS = {'TRANSFORMADOR': 'trafo', 'CHAVE FACA': 'faca', 'CHAVE FUSIVEL': 'fusivel', 'CHAVE REPETIDORA': 'repetidora',
                'CHAVE TELECOMANDADA': 'telecomandada', 'CHAVES': 'chave', 'RELIGADOR': 'religador', 'LOOP AUTOMATION': 'loop',
                'CAPACITOR': 'capacitor', 'REGULADOR': 'regulador', 'REBAIXADORA': 'rebaixadora'}
ITEM = re.compile(r'<Folder[^>]*>(?:\s*<name>(.*?)</name>)?|(</Folder>)|<Placemark>(.*?)</Placemark>', re.S)


def quilometros(pontos):
    return sum(hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 96.5) for a, b in zip(pontos, pontos[1:]))


def juntar(trechos):
    """Emenda os trechos poste a poste em linhas compridas, que o mapa desenha muito mais rápido."""
    pontas, usados, linhas = defaultdict(list), set(), []
    for indice, trecho in enumerate(trechos):
        pontas[trecho[0]].append(indice)
        pontas[trecho[-1]].append(indice)

    def seguir(linha):
        while True:
            livres = [indice for indice in pontas[linha[-1]] if indice not in usados]
            if len(livres) != 1 or len(pontas[linha[-1]]) > 2:
                return linha
            usados.add(livres[0])
            trecho = trechos[livres[0]]
            linha.extend(trecho[1:] if trecho[0] == linha[-1] else trecho[-2::-1])

    for indice, trecho in enumerate(trechos):
        if indice not in usados:
            usados.add(indice)
            linhas.append(seguir(seguir(list(trecho))[::-1]))
    return linhas


def ler(arquivo):
    achados, redes, ignorados = defaultdict(list), [], defaultdict(int)
    with zipfile.ZipFile(arquivo) as pacote:
        for nome in sorted(pacote.namelist()):
            if not nome.lower().endswith('.kml'):
                continue
            alimentador, pilha = Path(nome).stem.upper(), []
            trechos, equipamentos = defaultdict(list), defaultdict(list)
            for item in ITEM.finditer(pacote.read(nome).decode('utf-8', 'replace')):
                if item[2]:
                    pilha.pop()
                    continue
                if item[3] is None:
                    pilha.append((item[1] or '').strip())
                    continue
                texto, pasta = item[3], pilha[0] if pilha else ''
                rotulo = (re.search(r'<name>(.*?)</name>', texto, re.S) or ['', ''])[1].strip()
                coordenadas = re.search(r'<coordinates>(.*?)</coordinates>', texto, re.S)
                pontos = [(round(float(par.split(',')[1]), 6), round(float(par.split(',')[0]), 6)) for par in coordenadas[1].split()] if coordenadas else []
                if not pontos or any(not (LITORAL[0] < lat < LITORAL[1] and LITORAL[2] < lng < LITORAL[3]) for lat, lng in pontos):
                    ignorados['fora da região'] += 1
                elif pasta in FASES and len(pontos) > 1:
                    if pontos[0] != pontos[-1]:
                        trechos[FASES[pasta], rotulo].append(pontos)
                elif pasta in EQUIPAMENTOS:
                    equipamentos[EQUIPAMENTOS[pasta]].append([rotulo, *pontos[0]])
                elif pasta == 'POSTES':
                    if re.fullmatch(r'\d{5,}', rotulo):
                        achados[rotulo.lstrip('0')].append((*pontos[0], alimentador))
                else:
                    ignorados[pasta or 'sem pasta'] += 1
            linhas, extensao = defaultdict(list), defaultdict(float)
            for (fase, cabo), grupo in trechos.items():
                extensao[fase] += sum(map(quilometros, grupo))
                linhas[fase] += [[cabo, linha] for linha in juntar(grupo)]
            todos = [ponto for grupo in trechos.values() for trecho in grupo for ponto in trecho] or [tuple(e[1:]) for grupo in equipamentos.values() for e in grupo]
            if not todos:
                continue
            latitudes, longitudes = zip(*todos)
            resumo = {'km': {fase: round(valor, 1) for fase, valor in extensao.items()}, 'equipment': {tipo: len(lista) for tipo, lista in equipamentos.items()},
                      'bounds': [[min(latitudes), min(longitudes)], [max(latitudes), max(longitudes)]], 'center': [round(median(latitudes), 6), round(median(longitudes), 6)]}
            redes.append((alimentador, json.dumps(resumo), json.dumps({'lines': linhas, 'equipment': equipamentos}, ensure_ascii=False, separators=(',', ':'))))
    postes, repetidos = [], 0
    for numero, lugares in achados.items():
        lat, lng, _ = lugares[0]
        if any(abs(lat - outro[0]) > REPETIDO or abs(lng - outro[1]) > REPETIDO for outro in lugares):
            repetidos += 1
            continue
        postes.append((numero, lat, lng, ','.join(sorted({lugar[2] for lugar in lugares}))))
    return postes, repetidos, redes, dict(ignorados)


def main():
    argumentos = argparse.ArgumentParser(description='Guarda os postes e o traçado da rede dos KMLs.')
    argumentos.add_argument('arquivo', type=Path)
    argumentos.add_argument('--banco', type=Path, default=Path(__file__).resolve().parent.parent / 'dados' / 'planejamento.db')
    argumentos.add_argument('--gravar', action='store_true')
    opcoes = argumentos.parse_args()
    postes, repetidos, redes, ignorados = ler(opcoes.arquivo)
    print(f'{len(postes)} postes com posição única; {repetidos} números repetidos em lugares diferentes ficaram fora.')
    resumos = [json.loads(rede[1]) for rede in redes]
    print(f'{len(redes)} alimentadores e subestações;', {fase: round(sum(resumo['km'].get(fase, 0) for resumo in resumos)) for fase in FASES.values()}, 'km;',
          {tipo: sum(resumo['equipment'].get(tipo, 0) for resumo in resumos) for tipo in EQUIPAMENTOS.values()})
    print('Ignorados:', ignorados or 'nenhum', '| traçado:', round(sum(len(rede[2]) for rede in redes) / 1e6, 1), 'MB')
    if len(postes) < 1000 or not redes:
        raise SystemExit('Poucos dados reconhecidos. Confira se o arquivo é o dos KMLs da rede.')
    if not opcoes.gravar:
        print('Nada foi gravado. Use --gravar para guardar.')
        return
    if not opcoes.banco.is_file():
        raise SystemExit('Banco não encontrado.')
    with closing(sqlite3.connect(opcoes.banco, timeout=30)) as banco, banco:
        banco.execute('CREATE TABLE IF NOT EXISTS pole_positions(geo TEXT PRIMARY KEY,lat REAL NOT NULL,lng REAL NOT NULL,feeders TEXT NOT NULL)')
        banco.execute('CREATE TABLE IF NOT EXISTS network_feeders(feeder TEXT PRIMARY KEY,summary TEXT NOT NULL,data TEXT NOT NULL)')
        banco.execute('DELETE FROM pole_positions')
        banco.execute('DELETE FROM network_feeders')
        banco.executemany('INSERT INTO pole_positions(geo,lat,lng,feeders) VALUES(?,?,?,?)', postes)
        banco.executemany('INSERT INTO network_feeders(feeder,summary,data) VALUES(?,?,?)', redes)
    print('Postes e rede guardados.')


if __name__ == '__main__':
    main()
