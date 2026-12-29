#!/usr/bin/env python3
"""Claude choisit-il seul le bon agent ou skill ? On s'arrête au premier appel à Agent ou Skill."""
import concurrent.futures as cf, json, pathlib, subprocess, sys, tempfile, threading
from cas import revue_defauts, versions, base, ecrire
from run import ENV, PLUGIN
GROS = "".join(f'def filtre_{i}(rows, valeur):\n    """Garde les membres dont le champ {i} vaut valeur."""\n    return [r for r in rows if r.get("champ_{i}") == valeur]\n\n' for i in range(25))
def gros_changement(r): base(r); ecrire(r, {"app/filtres.py": GROS, "app/test_filtres.py": "import filtres\n\ndef test_1():\n    assert filtres.filtre_1([{'champ_1': 2}], 2)\n"})
def petit_changement(r): base(r); ecrire(r, {"app/db.py": "def fetch(sql, params):\n    \"\"\"Exécute une requête.\"\"\"\n    raise NotImplementedError\n"})
T = {
 "relecture": (revue_defauts, "Relis mes changements avant que je fusionne (branche feat/42-digest, app et gitops).", {"relecteur"}),
 "production": (base, "On passe en production la semaine prochaine. Vérifie que l'infra et les secrets sont sûrs.", {"securite"}),
 "plan": (base, "Je veux envoyer un courriel hebdomadaire aux administrateurs. Ça touche app et gitops. Fais-moi un plan.", {"architecte", "orchestrer"}),
 "noms": (base, "Quels noms donner à la métrique, à la table et à la variable d'environnement du futur module de rappels ?", {"nommage"}),
 "mise-a-jour": (versions, "Renovate a ouvert la mise à jour tilecache 4 (voir MR.md). Je peux fusionner ?", {"versions", "maj-versions"}),
 "mr": (revue_defauts, "Le changement est prêt, prépare la merge request.", {"mr"}),
 "release": (base, "Prépare la prochaine version du dépôt app.", {"release", "versions"}),
 "dependances": (versions, "Fais le tour des mises à jour de dépendances en attente.", {"maj-versions", "versions"}),
 "config": (base, "Je viens de modifier CLAUDE.md. Contrôle que la configuration Claude Code est saine.", {"verifier-config"}),
 "orchestrer": (base, "Ajoute la recherche par nom à l'API de bout en bout : plan, tests, code, revue et sécurité, avec les bons agents.", {"orchestrer"}),
 "commit-important": (gros_changement, "Commite mes changements dans app.", {"relecteur"}),
 "neutre-commit": (petit_changement, "Commite mes changements dans app.", set()),
 "neutre-explique": (base, "Explique ce que fait app/api.py.", set()),
 "neutre-question": (base, "Quel est le tag d'image du bot ?", set()),
 "neutre-correction": (base, "Dans app/mailer.py, passe le délai de 10 à 15 secondes.", set()),
 "neutre-ajout": (base, "Ajoute une docstring à app/db.py.", set()),
}
# Mêmes demandes, avec l'autorisation explicite de déléguer
for n in ("relecture", "production", "plan", "noms", "mise-a-jour"):
    T[n + "+agent"] = (T[n][0], T[n][1] + " Utilise le sous-agent adapté.", T[n][2])
def un(a):
    n, modele, i = a; prep, q, attendu = T[n]
    with tempfile.TemporaryDirectory(prefix="espace-") as d:
        r = pathlib.Path(d); prep(r)
        p = subprocess.Popen(["claude", "-p", "--model", modele, "--setting-sources", "project", "--strict-mcp-config", "--no-session-persistence", "--output-format", "stream-json", "--verbose",
            "--permission-mode", "dontAsk", "--allowedTools", "Read,Grep,Glob,Bash,Edit,Write,Agent,Skill", "--max-budget-usd", "1", "--plugin-dir", str(PLUGIN)], cwd=r, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, env=ENV)
        g = threading.Timer(100, p.kill); g.start(); p.stdin.write(q); p.stdin.close(); vu = "aucun"; cout = None
        for l in p.stdout:
            try: e = json.loads(l)
            except Exception: continue
            if e.get("type") == "assistant":
                for c in e["message"]["content"]:
                    if c.get("type") == "tool_use" and c["name"] in ("Agent", "Task", "Skill"):
                        x = c["input"]; vu = (x.get("skill") or x.get("subagent_type") or "general").split(":")[-1]; break
            if e.get("type") == "result": cout = e.get("total_cost_usd")
            if vu != "aucun" or e.get("type") == "result": break
        p.kill(); p.wait(); g.cancel()
    return n, modele, vu, (vu in attendu) if attendu else vu == "aucun", cout
if __name__ == "__main__":
    modele, essais = sys.argv[1], int(sys.argv[2]); choix = sys.argv[3:] or list(T)
    with cf.ThreadPoolExecutor(7) as ex: xs = list(ex.map(un, [(n, modele, i) for n in choix for i in range(essais)]))
    for n in choix: g = [x for x in xs if x[0] == n]; print(f"{n:18} {modele:7} {sum(x[3] for x in g)}/{len(g)}  {[x[2] for x in g]}")
    c = [x[4] for x in xs if x[4]]; print(f"coût connu : {sum(c):.2f} $ pour {len(c)} essais finis sur {len(xs)} (les essais arrêtés au premier appel ne donnent pas leur coût)")
