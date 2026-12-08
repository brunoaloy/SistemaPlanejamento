#!/usr/bin/env python3
"""Limpa os dados operacionais do Sistema de Planejamento para iniciar testes.

Preserva usuários, equipes, localidades de referência e configurações da integração.
Cria backup SQLite antes de qualquer alteração. Exige servidor parado e confirmação textual.
"""
from pathlib import Path
from datetime import datetime
import sqlite3
import socket
import sys

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "dados" / "planejamento.db"
PORT = 8766

# Dados operacionais que serão zerados. A ordem respeita as referências entre tabelas.
CLEAR_TABLES = [
    "service_return_history",
    "service_returns",
    "schedule_history",
    "program_services",
    "service_base_exclusions",
    "service_edit_history",
    "service_plan_links",
    "services",
    "google_import_receipts",
    "import_batches",
    "unavailabilities",
    "extra_demands",
]
# Usuários continuam cadastrados, mas todos precisarão entrar novamente.
CLEAR_SESSIONS = True
CLEAR_SYNC_MARKERS = (
    "google_sheets_last_sync_at",
    "google_sheets_last_sync_by",
    "google_sheets_last_sync_counts",
)


def server_is_running() -> bool:
    try:
        with socket.create_connection(("127.0.0.1", PORT), timeout=0.6):
            return True
    except OSError:
        return False


def table_exists(conn: sqlite3.Connection, table: str) -> bool:
    return conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)
    ).fetchone() is not None


def count_rows(conn: sqlite3.Connection, table: str) -> int:
    if not table_exists(conn, table):
        return 0
    return int(conn.execute(f' SELECT COUNT(*) FROM "{table}"').fetchone()[0])


def create_backup() -> Path:
    backup_dir = ROOT / "dados" / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup = backup_dir / f"planejamento_antes_reset_{stamp}.db"
    source = sqlite3.connect(str(DB), timeout=30)
    target = sqlite3.connect(str(backup), timeout=30)
    try:
        source.execute("PRAGMA wal_checkpoint(FULL)")
        source.backup(target)
        result = target.execute("PRAGMA integrity_check").fetchone()[0]
        if result != "ok":
            raise RuntimeError(f"Backup não passou na integridade: {result}")
    finally:
        target.close()
        source.close()
    return backup


def main() -> int:
    print("=" * 66)
    print(" SISTEMA DE PLANEJAMENTO - LIMPEZA PARA NOVO CICLO DE TESTES")
    print("=" * 66)
    print(f"Pasta do sistema: {ROOT}")
    print(f"Banco de dados:   {DB}")
    print()

    if not DB.is_file():
        print("ERRO: Banco não encontrado. Nenhum arquivo foi alterado.")
        return 2
    if server_is_running():
        print(f"ERRO: O servidor parece estar ativo na porta {PORT}.")
        print("Pare INICIAR_SERVIDOR.bat com Ctrl+C e execute novamente.")
        return 3

    conn = sqlite3.connect(str(DB), timeout=30)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA foreign_keys=ON")
        integrity = conn.execute("PRAGMA integrity_check").fetchone()[0]
        if integrity != "ok":
            print(f"ERRO: Banco com problema de integridade: {integrity}")
            return 4
        required = ["app_users", "services", "import_batches", "program_services", "service_returns"]
        missing = [t for t in required if not table_exists(conn, t)]
        if missing:
            print("ERRO: Este banco não parece ser da versão esperada. Faltam: " + ", ".join(missing))
            return 5

        print("Resumo atual dos dados que serão limpos:")
        for table in CLEAR_TABLES:
            if table_exists(conn, table):
                print(f"  {table}: {count_rows(conn, table):,} registro(s)")
        print(f"  app_sessions: {count_rows(conn, 'app_sessions'):,} sessão(ões) (serão encerradas)")
        print()
        print("SERÃO PRESERVADOS:")
        print("  - Contas de usuário e perfis (app_users)")
        print("  - Equipes cadastradas (teams)")
        print("  - Localidades de referência (extra_demand_cities)")
        print("  - Link/GID do Google Sheets e demais configurações")
        print("  - Credencial Google na pasta secrets (fora do banco)")
        print()
        print("SERÃO ZERADOS:")
        print("  - Ordens importadas, lotes e vínculos de pacote/mês")
        print("  - Programações, histórico de programação e retornos")
        print("  - Exclusões/restaurações da Base e histórico de edição")
        print("  - Indisponibilidades e demandas extras cadastradas")
        print("  - Sessões ativas e indicadores da última sincronização")
        print()
    finally:
        conn.close()

    confirm = input('Para continuar, digite exatamente ZERAR DADOS OPERACIONAIS: ').strip()
    if confirm != "ZERAR DADOS OPERACIONAIS":
        print("Cancelado. Nenhum dado foi alterado.")
        return 0

    try:
        backup_path = create_backup()
        print(f"Backup criado: {backup_path}")
        conn = sqlite3.connect(str(DB), timeout=30)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA foreign_keys=OFF")
            conn.execute("BEGIN IMMEDIATE")
            existing_tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            for table in CLEAR_TABLES:
                if table in existing_tables:
                    conn.execute(f'DELETE FROM "{table}"')
            if CLEAR_SESSIONS and "app_sessions" in existing_tables:
                conn.execute("DELETE FROM app_sessions")
            if "app_settings" in existing_tables:
                for key in CLEAR_SYNC_MARKERS:
                    conn.execute("DELETE FROM app_settings WHERE key=?", (key,))
            # Zera contadores apenas das tabelas operacionais; IDs de usuários/equipes são preservados.
            if "sqlite_sequence" in existing_tables:
                for table in CLEAR_TABLES:
                    conn.execute("DELETE FROM sqlite_sequence WHERE name=?", (table,))
            conn.commit()
            conn.execute("PRAGMA foreign_keys=ON")
            fk_errors = conn.execute("PRAGMA foreign_key_check").fetchall()
            if fk_errors:
                raise RuntimeError(f"Foram encontradas {len(fk_errors)} inconsistência(s) de chave estrangeira.")
            result = conn.execute("PRAGMA integrity_check").fetchone()[0]
            if result != "ok":
                raise RuntimeError(f"Verificação de integridade falhou: {result}")
            print("\nLimpeza concluída. Contagem após limpeza:")
            for table in CLEAR_TABLES:
                if table_exists(conn, table):
                    print(f"  {table}: {count_rows(conn, table):,}")
            print(f"  app_users preservados: {count_rows(conn, 'app_users'):,}")
            print(f"  teams preservadas: {count_rows(conn, 'teams'):,}")
            print("\nBanco íntegro. O backup está guardado em dados\\backups.")
            print("Inicie novamente o servidor e entre com seu usuário habitual.")
            return 0
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
    except Exception as exc:
        print(f"ERRO durante a limpeza: {exc}")
        print("O backup anterior permanece disponível em dados\\backups.")
        return 6


if __name__ == "__main__":
    raise SystemExit(main())
