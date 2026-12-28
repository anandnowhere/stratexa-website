import argparse, getpass
from .config import Settings
from .db import Database
from .main import iso, now
from .security import hash_password

def main():
    p = argparse.ArgumentParser(prog="stratexa-api"); sub = p.add_subparsers(dest="cmd", required=True)
    for name in ("create-admin", "promote-admin"):
        q = sub.add_parser(name); q.add_argument("email"); q.add_argument("--name", default="Stratexa Admin")
    sub.add_parser("init-db")
    a = p.parse_args(); s = Settings(); db = Database(s.database_path)
    if a.cmd == "init-db": print(f"Database ready: {s.database_path}"); return
    email = a.email.lower(); row = db.one("SELECT * FROM customers WHERE email=?", (email,))
    if a.cmd == "create-admin" and not row:
        password = getpass.getpass("Admin password: ")
        if len(password) < 12: raise SystemExit("Use at least 12 characters")
        db.execute("INSERT INTO customers(name,email,password_hash,is_admin,created_at,updated_at) VALUES(?,?,?,?,?,?)",
                   (a.name, email, hash_password(password), 1, iso(now()), iso(now())))
    elif row:
        db.execute("UPDATE customers SET is_admin=1,updated_at=? WHERE id=?", (iso(now()), row["id"]))
    else: raise SystemExit("Customer not found; use create-admin")
    print(f"Admin ready: {email}")
if __name__ == "__main__": main()
