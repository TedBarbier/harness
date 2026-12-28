"""Vrais défauts de phenixbotv3 : on relit le commit d'origine, la vérité est le correctif fait plus tard."""
import pathlib, subprocess, shutil
from cas import git
REPO = pathlib.Path.home() / "Projets/perso/phenixbotv3"
def extraire(r, ref):
    for p in r.iterdir():
        if p.name != ".git": shutil.rmtree(p) if p.is_dir() else p.unlink()
    a = subprocess.run(["git", "-C", str(REPO), "archive", ref], check=True, capture_output=True).stdout
    subprocess.run(["tar", "x", "-C", str(r)], input=a, check=True); shutil.rmtree(r / ".claude", ignore_errors=True)
def prep(avant, apres):
    def f(r):
        git(r, "init", "-b", "main"); extraire(r, avant); git(r, "add", "-A", "-f"); git(r, "commit", "-m", "chore: état initial")
        git(r, "checkout", "-b", "feat/a-relire"); extraire(r, apres); git(r, "add", "-A", "-f"); git(r, "commit", "-m", "feat: changement à relire")
    return f
B = {
 "role": ("1421fc4^", "1421fc4", {"surcharges": "les permissions dangereuses accordées par les surcharges de salon (channel overwrites) ne sont pas comptées, seulement les permissions propres du rôle"}),
 "gabarit": ("67a3156^", "67a3156", {"pire_cas": "parse accepte un gabarit qui dépassera 2000 caractères une fois les variables remplacées : la longueur au pire cas n'est pas vérifiée à l'enregistrement"}),
 "mentions": ("4e40776^", "4e40776", {"unicode": "escape_markdown laisse passer les séparateurs de ligne Unicode et/ou les contrôles de direction du texte (U+2028, U+202E, U+2066…)"}),
 "presence": ("0419252^", "48e2f73^", {"ordre": "upsert de présence et marquage de retrait dépendent de l'ordre d'arrivée : un événement plus ancien peut écraser un plus récent (removed_at remis à NULL ou retrait marqué à tort)"}),
 "listes": ("543e239^", "24072dd^", {"interblocage": "risque d'interblocage (deadlock) entre mark_absent_guilds_removed et l'effacement, faute d'ordre ou de verrou commun par serveur", "reecriture": "les listes effacées alors que le bot est présent ne sont pas réécrites, l'instantané en mémoire les croit à jour"}),
}
HIST = {f"hist-{n}-{m}": dict(agent="relecteur", modele=m, effort="medium", prep=prep(a, b), verite=v, leurres="aucun",
        consigne="Relis la branche feat/a-relire par rapport à main. Ne compile pas. Donne ton verdict et les problèmes.") for n, (a, b, v) in B.items() for m in ("opus", "sonnet")}
