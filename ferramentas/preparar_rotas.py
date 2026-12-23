"""Prepara o mapa de ruas do litoral usado pelo Planejamento inteligente (OSRM + OpenStreetMap).

Uso: python ferramentas/preparar_rotas.py [--destino dados/rotas]

Baixa o mapa do Sul (cerca de 440 MB), recorta o litoral e monta a pasta de rotas. Leva perto de 15 minutos,
usa até 3 GB de memória e roda em prioridade baixa; prefira fazer fora do expediente. A pasta antiga só é
trocada no fim, com tudo pronto. Se ela estiver em uso, pause o servidor antes.
"""
import argparse
import ctypes
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

MAPA = 'https://download.geofabrik.de/south-america/brazil/sul-latest.osm.pbf'
PACOTES = ('osrm-bindings==26.10.0.post1.dev0', 'osmium==4.4.0')
SUL, NORTE, OESTE, LESTE = -31.7, -28.8, -51.7, -49.3


def prioridade_baixa():
    kernel = ctypes.windll.kernel32
    kernel.GetCurrentProcess.restype = ctypes.c_void_p
    kernel.SetPriorityClass(ctypes.c_void_p(kernel.GetCurrentProcess()), 0x4000)


def baixar(destino):
    with urllib.request.urlopen(MAPA, timeout=60) as resposta:
        endereco = resposta.geturl()  # o link "latest" leva ao arquivo do dia, que tem a própria assinatura
        soma = hashlib.md5()
        with destino.open('wb') as arquivo:
            while bloco := resposta.read(1024 * 1024):
                arquivo.write(bloco)
                soma.update(bloco)
    with urllib.request.urlopen(endereco + '.md5', timeout=60) as resposta:
        esperado = resposta.read().decode().split()[0]
    if soma.hexdigest() != esperado:
        raise SystemExit('O mapa baixado não confere com a assinatura oficial. Tente de novo.')
    return (re.search(r'(\d{6})\.osm', endereco) or [''])[0][:6]


def recortar(origem, destino):
    """Fica só com as ruas do litoral e as proibições de conversão entre elas. Roda dentro do ambiente isolado."""
    import osmium
    ficaram = set()
    with osmium.BackReferenceWriter(destino, ref_src=origem, overwrite=True) as saida:
        ruas = (osmium.FileProcessor(origem, osmium.osm.NODE | osmium.osm.WAY).with_locations('flex_mem')
                .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter('highway', 'route')))
        for rua in ruas:
            if 'highway' not in rua.tags and rua.tags.get('route') != 'ferry':
                continue
            if any(ponto.location.valid() and SUL < ponto.lat < NORTE and OESTE < ponto.lon < LESTE for ponto in (rua.nodes[0], rua.nodes[-1])):
                saida.add_way(rua)
                ficaram.add(rua.id)
        for regra in osmium.FileProcessor(origem, osmium.osm.RELATION).with_filter(osmium.filter.KeyFilter('restriction')):
            membros = [membro.ref for membro in regra.members if membro.type == 'w']
            if membros and all(membro in ficaram for membro in membros):
                saida.add_relation(regra)
    print('Ruas no recorte:', len(ficaram), flush=True)


def main():
    argumentos = argparse.ArgumentParser(description='Prepara o mapa de ruas do Planejamento inteligente.')
    argumentos.add_argument('--destino', type=Path, default=Path(__file__).resolve().parent.parent / 'dados' / 'rotas')
    argumentos.add_argument('--recortar', nargs=2, help=argparse.SUPPRESS)
    opcoes = argumentos.parse_args()
    prioridade_baixa()
    if opcoes.recortar:
        return recortar(*opcoes.recortar)
    destino = opcoes.destino.resolve()
    destino.parent.mkdir(parents=True, exist_ok=True)
    rodar = lambda *comando, **extra: subprocess.run([str(item) for item in comando], check=True, **extra)
    with tempfile.TemporaryDirectory(prefix='rotas-', dir=destino.parent, ignore_cleanup_errors=True) as pasta:
        pasta = Path(pasta)
        python = pasta / 'venv' / 'Scripts' / 'python.exe'
        print('Baixando o programa de rotas...', flush=True)
        rodar(sys.executable, '-m', 'venv', pasta / 'venv')
        rodar(python, '-m', 'pip', 'install', '-q', '--disable-pip-version-check', '--only-binary', ':all:', *PACOTES)
        pacotes = pasta / 'venv' / 'Lib' / 'site-packages'
        nova = pasta / 'nova'
        nova.mkdir()
        # As bibliotecas ficam ao lado do programa, para ele abrir sem mudar nada no Windows.
        for biblioteca in (pacotes / 'osrm_bindings.libs').glob('*.dll'):
            shutil.copy2(biblioteca, nova)
        shutil.copy2(pacotes / 'osrm' / 'bin' / 'osrm-routed.exe', nova)
        print('Baixando o mapa...', flush=True)
        data = baixar(pasta / 'sul.osm.pbf')
        print('Recortando o litoral...', flush=True)
        rodar(python, '-I', '-X', 'utf8', Path(__file__).resolve(), '--recortar', pasta / 'sul.osm.pbf', nova / 'litoral.osm.pbf')
        (pasta / 'sul.osm.pbf').unlink()
        ambiente = {**os.environ, 'PATH': f"{pacotes / 'osrm_bindings.libs'};{os.environ['PATH']}"}
        print('Calculando as rotas...', flush=True)
        ferramentas, registro = pacotes / 'osrm' / 'bin', subprocess.DEVNULL
        rodar(ferramentas / 'osrm-extract.exe', '-t', 2, '-p', pacotes / 'osrm' / 'share' / 'profiles' / 'car.lua', 'litoral.osm.pbf', cwd=nova, env=ambiente, stdout=registro)
        rodar(ferramentas / 'osrm-contract.exe', '-t', 2, 'litoral.osrm', cwd=nova, env=ambiente, stdout=registro)
        (nova / 'litoral.osm.pbf').unlink()
        (nova / 'mapa.txt').write_text(data, encoding='utf-8')
        antiga = destino.with_name(destino.name + '-anterior')
        shutil.rmtree(antiga, ignore_errors=True)
        if destino.exists():
            destino.rename(antiga)
        nova.rename(destino)
        shutil.rmtree(antiga, ignore_errors=True)
    print('Mapa de ruas pronto em', destino)


if __name__ == '__main__':
    main()
