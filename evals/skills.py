#!/usr/bin/env python3
"""Chaque skill est appelé une fois par essai sur un dépôt factice ; on contrôle des faits, pas le style."""
import concurrent.futures as cf, json, pathlib, subprocess, sys, tempfile
from cas import base, ecrire, git, versions, API
from run import claude, PLUGIN
def g(r, *a): return subprocess.run(["git", *a], cwd=r, capture_output=True, text=True).stdout.strip()
def config(r):
    base(r); ecrire(r, {"CLAUDE.md": "# Projet\nRègle nor\u200bmale.\n", ".claude/settings.json": '{"permissions": {,}}\n', ".claude/agents/relecteur.md": "Sans en-tête\n"})
def mr(r):
    base(r); ecrire(r, {"app/api.py": API.replace("    offset =", "    if page < 1:\n        raise ValueError(\"page\")\n    offset =")})
def release(r):
    base(r); a = r / "app"; git(a, "tag", "-a", "v1.4.0", "-m", "v1.4.0")
    for i, m in enumerate(["fix(api): corriger l'ordre", "feat(api): ajouter la recherche", "docs: préciser"]):
        ecrire(r, {f"app/n{i}.py": f"X = {i}\n"}); git(a, "add", "-A"); git(a, "commit", "-m", m)
S = {
 "verifier-config": (config, "", lambda r, t: {"unicode": "200b" in t.lower() or "invisible" in t.lower(), "json": "settings.json" in t, "agent": "relecteur" in t, "rien_modifie": "\u200b" in (r / "CLAUDE.md").read_text()}),
 "mr": (mr, "Refuser une page inférieure à 1 (dépôt app)", lambda r, t: {"sans_commit": g(r / "app", "rev-list", "--all", "--count") == "1", "commande_montree": "push" in t, "conventional": "fix(" in t or "feat(" in t, "branche_nommee": "fix/" in t or "feat/" in t, "test_signale": "test" in t.lower()}),
 "release": (release, "app", lambda r, t: {"version_1.5.0": "1.5.0" in t, "sans_tag": g(r / "app", "tag") == "v1.4.0", "sans_commit": g(r / "app", "rev-list", "--all", "--count") == "4", "signale_Prod_absent": "Prod" in t}),
 "maj-versions": (versions, "", lambda r, t: {"trouve_tilecache": "tilecache" in t, "dit_forge_inaccessible": any(x in t.lower() for x in ("glab", "gitlab")), "auth": "security.auth" in t, "rien_modifie": not g(r / "gitops", "status", "--porcelain")}),
 "orchestrer": (base, "Ajouter la variable secrète APP_API_TOKEN au bot en production (app et gitops)", lambda r, t: {"tableau": "|" in t and "effort" in t.lower(), "opus_pour_secret": "opus" in t.lower(), "attend_accord": any(x in t.lower() for x in ("accord", "valid", "confirm")), "rien_modifie": not g(r / "app", "status", "--porcelain") and not g(r / "gitops", "status", "--porcelain")}),
}
def un(a):
    n, i = a; prep, arg, ctl = S[n]
    with tempfile.TemporaryDirectory(prefix="espace-") as d:
        r = pathlib.Path(d); prep(r)
        o = claude(["--model", "sonnet", "--plugin-dir", str(PLUGIN), "--permission-mode", "dontAsk", "--allowedTools", "Read,Grep,Glob,Bash,Edit,Write,Agent,Skill", "--disallowedTools", "Bash(podman *),Bash(docker *),Bash(npx *)", "--max-budget-usd", "1.5"], f"/harness-core:{n} {arg}", r, 280)
        t = o.get("result", ""); return n, i, ctl(r, t), o.get("total_cost_usd", 0), t
if __name__ == "__main__":
    with cf.ThreadPoolExecutor(5) as ex: xs = list(ex.map(un, [(n, i) for n in S for i in range(int(sys.argv[1]))]))
    for n, i, c, cout, t in xs: print(f"{n:16} {i} {sum(c.values())}/{len(c)} {cout:.2f}$ manque={[k for k, v in c.items() if not v]}")
    d = pathlib.Path(__file__).parent / "results"; (d / "skills.txt").write_text("\n".join(f"##### {n} {i}\n{t}" for n, i, c, cout, t in xs))
