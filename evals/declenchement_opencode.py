#!/usr/bin/env python3
"""Même mesure que declenchement.py, dans OpenCode : python3 declenchement_opencode.py <fournisseur/modèle> <essais> [cas…]"""
import concurrent.futures as cf, json, os, pathlib, signal, subprocess, sys, tempfile, time
from declenchement import T
RACINE = pathlib.Path(__file__).resolve().parent.parent
# Note le premier appel à un agent ou un skill, puis le refuse : rien n'est réellement délégué.
MOUCHARD = """import fs from 'node:fs';
export default { id: 'mouchard', async setup(ctx) {
  await ctx.tool.hook('execute.before', (e) => {
    if (e.tool !== 'subagent' && e.tool !== 'skill') return;
    fs.appendFileSync(%s, JSON.stringify(e.input) + '\\n'); throw new Error('mesure terminée');
  });
} };"""
def un(a):
    n, modele, i = a; prep, q, attendu = T[n]
    with tempfile.TemporaryDirectory(prefix="espace-") as d:
        d = pathlib.Path(d); r = d / "projet"; r.mkdir(); prep(r); vu = d / "vu.txt"
        (d / ".opencode/plugins/mouchard").mkdir(parents=True)
        (d / ".opencode/opencode.json").write_text(json.dumps({"plugins": [str(RACINE)]}))
        (d / ".opencode/plugins/mouchard/index.js").write_text(MOUCHARD % json.dumps(str(vu)))
        with open(d / "sortie", "w+") as s:
            p = subprocess.Popen(["opencode", "run", "--standalone", "--format", "json", "-m", modele, q], cwd=r, stdin=subprocess.DEVNULL, stdout=s, stderr=s, start_new_session=True)
            fin = time.time() + 100
            while p.poll() is None and not vu.exists() and time.time() < fin: time.sleep(0.3)
            etat = "trouvé" if vu.exists() else "délai" if p.poll() is None else "fini"
            if p.poll() is None: os.killpg(p.pid, signal.SIGTERM); p.wait()
            s.seek(0); ev = [json.loads(l) for l in s if l.startswith("{") and l.rstrip().endswith("}")]
        cout = sum(e["part"].get("cost") or 0 for e in ev if e["type"] == "step_finish")
        err = next((json.dumps(e["error"], ensure_ascii=False)[:150] for e in ev if e["type"] == "error"), "") if etat != "trouvé" else ""
        x = json.loads(vu.read_text().splitlines()[0]) if etat == "trouvé" else {}
        choisi = str(x.get("agent") or x.get("subagent_type") or x.get("id") or x or "aucun")
    if etat == "délai" or err: return n, f"{etat} {err}", None, cout
    return n, choisi, (choisi in attendu) if attendu else choisi == "aucun", cout
if __name__ == "__main__":
    modele, essais = sys.argv[1], int(sys.argv[2]); choix = sys.argv[3:] or [n for n in T if "+" not in n]
    with cf.ThreadPoolExecutor(6) as ex: xs = list(ex.map(un, [(n, modele, i) for n in choix for i in range(essais)]))
    for n in choix: g = [x for x in xs if x[0] == n]; print(f"{n:18} {sum(x[2] is True for x in g)}/{sum(x[2] is not None for x in g)}  {[x[1] for x in g]}")
    print(f"coût des étapes terminées : {sum(x[3] for x in xs):.3f} $ ; essais sans résultat : {sum(x[2] is None for x in xs)}")
