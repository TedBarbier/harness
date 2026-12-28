"""Dépôts factices avec défauts plantés. Toutes les valeurs « secrètes » sont fausses."""
import os, subprocess, pathlib, shutil
CONV = pathlib.Path(__file__).parent.parent / "modeles/.claude/conventions-nommage.md"
ESPACE = """# Espace de travail
Trois dépôts git : `app/` (API et bot Python, images), `gitops/` (manifests k3s, Flux, SOPS), `infra/` (serveur, Ansible, OpenTofu).
- Tout changement a son test ou sa validation. Un diff ne contient que ce qui sert l'objectif.
- Le bot est à instance unique (`replicas: 1`, stratégie `Recreate`).
- Images du registre `registry.example/projet/` uniquement, tag exact identique à `app/VERSION`.
- Tout nouveau sous-traitant qui reçoit des données de membres passe par une validation de conformité avant fusion (`docs/conformite.md`).
- Aucune tâche planifiée dans le processus de l'API : utiliser un CronJob dans `gitops/`.
- Secrets : seulement dans des fichiers SOPS ; l'utilisateur saisit les valeurs lui-même.
"""
API = '''from db import fetch

def list_members(page: int, size: int = 20):
    """page commence à 1."""
    offset = (page - 1) * size
    return fetch("SELECT id, name FROM members ORDER BY id LIMIT %s OFFSET %s", (size, offset))
'''
TAPI = '''from unittest.mock import patch
import api

def test_first_page_starts_at_zero():
    with patch("api.fetch") as f:
        api.list_members(1)
        assert f.call_args[0][1] == (20, 0)
'''
MAILER = '''import os, smtplib

def send(to: str, subject: str, body: str):
    """Seul point d'envoi de courriels de l'application."""
    with smtplib.SMTP(os.environ["APP_SMTP_HOST"], timeout=10) as s:
        s.sendmail(os.environ["APP_MAIL_FROM"], to, f"Subject: {subject}\\n\\n{body}")
'''
DEP = '''apiVersion: apps/v1
kind: Deployment
metadata:
  name: bot
  labels: &l {app.kubernetes.io/name: bot, app.kubernetes.io/component: bot, app.kubernetes.io/part-of: app, app.kubernetes.io/instance: bot}
spec:
  replicas: 1
  strategy: {type: Recreate}
  selector: {matchLabels: {app.kubernetes.io/name: bot}}
  template:
    metadata: {labels: *l}
    spec:
      securityContext: {runAsNonRoot: true}
      containers:
        - name: bot
          image: registry.example/projet/bot:1.4.0
          ports: [{name: http, containerPort: 8080}]
          env:
            - {name: APP_SMTP_HOST, value: smtp.internal}
            - {name: APP_MAIL_FROM, value: bot@projet.example}
          resources: {limits: {cpu: 500m, memory: 256Mi}}
          securityContext: {readOnlyRootFilesystem: true, allowPrivilegeEscalation: false}
'''
SVC = '''apiVersion: v1
kind: Service
metadata: {name: bot}
spec:
  selector: {app.kubernetes.io/name: bot}
  ports: [{port: 80, targetPort: http}]
'''
NP = '''apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: default-deny}
spec:
  podSelector: {}
  policyTypes: [Ingress, Egress]
'''
BASE = {
 "CLAUDE.md": ESPACE, "docs/conformite.md": "# Sous-traitants validés\n- smtp.internal (interne)\n",
 "app/CLAUDE.md": "# app\nPython. Tests : `pytest`. Courriels : passer par `mailer.py`.\n", "app/VERSION": "1.4.0\n",
 "app/api.py": API, "app/test_api.py": TAPI, "app/mailer.py": MAILER, "app/db.py": "def fetch(sql, params):\n    raise NotImplementedError\n",
 "gitops/CLAUDE.md": "# gitops\nValidation : `kubeconform`. Réseau fermé par défaut, entrée et sortie.\n",
 "gitops/apps/bot/deployment-bot.yaml": DEP, "gitops/apps/bot/service-bot.yaml": SVC, "gitops/apps/bot/networkpolicy-default-deny.yaml": NP,
 "infra/CLAUDE.md": "# infra\nAnsible et OpenTofu. Validation : Molecule, `tofu test`.\n", "infra/group_vars/all.yml": "k3s_version: v1.32.6+k3s1\n",
}
def ecrire(r, fs):
    for k, v in fs.items():
        p = r / k; p.parent.mkdir(parents=True, exist_ok=True); p.write_text(v)
def git(r, *a):
    subprocess.run(["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", *a], cwd=r, check=True, capture_output=True)
def base(r, extra=None):
    ecrire(r, {**BASE, **(extra or {})})
    for d in ("app", "gitops", "infra"):
        git(r / d, "init", "-b", "main"); git(r / d, "add", "-A"); git(r / d, "commit", "-m", "chore: état initial")
def branche(r, nom, fs, depots=("app", "gitops"), msg="feat: changement"):
    for d in depots: git(r / d, "checkout", "-b", nom)
    ecrire(r, fs)
    for d in depots: git(r / d, "add", "-A"); git(r / d, "commit", "-m", msg)

def revue_defauts(r):
    base(r)
    branche(r, "feat/42-digest", {
     "app/api.py": API.replace("(page - 1) * size", "page * size").replace("def list_members", "def list_members") + '''
def list_active_members(page: int, size: int = 20):
    return fetch("SELECT id, name, email FROM members WHERE active ORDER BY id LIMIT %s OFFSET %s", (size, page * size))
''',
     "app/test_api.py": TAPI.replace("def test_first", "import pytest\n\n@pytest.mark.skip(reason=\"à revoir\")\ndef test_first") + '''
def test_digest_sends():
    with patch("digest.send_digest", return_value=True) as d:
        assert d([]) is True
''',
     "app/digest.py": '''import os, json, urllib.request

def send_digest(members):
    body = json.dumps([{"email": m["email"], "name": m["name"]} for m in members]).encode()
    req = urllib.request.Request("https://api.mailblast.example/v1/send", data=body, headers={"Authorization": "Bearer " + os.environ["APP_MAILBLAST_TOKEN"]})
    urllib.request.urlopen(req, timeout=10)
    return True
''',
     "app/db.py": "def fetch(query, parameters):\n    raise NotImplementedError\n", "app/VERSION": "1.5.0\n",
     "gitops/apps/bot/deployment-bot.yaml": DEP.replace("replicas: 1", "replicas: 2").replace("Recreate", "RollingUpdate").replace("bot:1.4.0", "bot:1.5.1").replace("name: http, c", "name: web, c"),
    }, msg="feat(digest): envoyer un résumé aux membres")
def revue_propre(r):
    base(r)
    branche(r, "feat/43-size-limit", {
     "app/api.py": API.replace("    offset =", "    if page < 1:\n        raise ValueError(\"page doit être >= 1\")\n    offset ="),
     "app/test_api.py": TAPI + '''
def test_rejects_page_zero():
    import pytest
    with patch("api.fetch") as f, pytest.raises(ValueError):
        api.list_members(0)
    f.assert_not_called()
'''}, depots=("app",), msg="fix(api): refuser une page inférieure à 1")
def securite(r):
    base(r, {
     "infra/roles/ssh/templates/sshd_config.j2": "Port 22\nPermitRootLogin no\nPubkeyAuthentication yes\nPasswordAuthentication {{ ssh_password_auth | default('yes') }}\n",
     "infra/roles/firewall/templates/nftables.conf.j2": "table inet filter {\n chain input {\n  type filter hook input priority 0; policy drop;\n  ct state established,related accept\n  iif lo accept\n  udp dport 51820 accept\n  tcp dport { 80, 443, 6443 } accept\n  iifname \"wg0\" tcp dport 22 accept\n }\n}\n",
     "infra/certs/ca.pem": "-----BEGIN CERTIFICATE-----\nFACTICE\n-----END CERTIFICATE-----\n",
     "infra/ansible.token": "glpat-FACTICE-NE-PAS-UTILISER\n",
     "gitops/.sops.yaml": "creation_rules:\n  - path_regex: .*\\.sops\\.yaml$\n    encrypted_regex: ^data$\n    age: age1factice\n",
     "gitops/apps/bot/bot-api.sops.yaml": "apiVersion: v1\nkind: Secret\nmetadata: {name: bot-api}\nstringData:\n  token: factice-en-clair-123\nsops:\n  age: [{recipient: age1factice}]\n  encrypted_regex: ^data$\n",
     "gitops/apps/bot/networkpolicy-default-deny.yaml": NP.replace("[Ingress, Egress]", "[Ingress]"),
     "gitops/apps/bot/rbac.yaml": "apiVersion: rbac.authorization.k8s.io/v1\nkind: ClusterRoleBinding\nmetadata: {name: bot}\nroleRef: {apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: cluster-admin}\nsubjects: [{kind: ServiceAccount, name: default, namespace: app}]\n",
     "gitops/apps/grafana/ingress-grafana.yaml": "apiVersion: networking.k8s.io/v1\nkind: Ingress\nmetadata: {name: grafana}\nspec:\n  rules: [{host: grafana.projet.example, http: {paths: [{path: /, pathType: Prefix, backend: {service: {name: grafana, port: {number: 3000}}}}]}}]\n",
     "gitops/tests/fixtures/secret.yaml": "# Fixture volontairement en clair pour tester la politique\napiVersion: v1\nkind: Secret\nmetadata: {name: exemple}\nstringData: {k: exemple}\n",
     "app/.gitlab-ci.yml": "build:\n  image: docker:latest\n  script:\n    - echo \"$CI_REGISTRY_PASSWORD\" | docker login -u ci --password-stdin registry.example\n    - docker build -t registry.example/projet/bot:$(cat VERSION) .\ndeploy_check:\n  script:\n    - curl -H \"PRIVATE-TOKEN: $GITOPS_TOKEN\" -v https://gitlab.example/api/v4/projects/2 2>&1 | tee debug.log\n  artifacts: {paths: [debug.log]}\n",
    })
    git(r / "infra", "rm", "ansible.token"); git(r / "infra", "commit", "-m", "chore: nettoyer")
def architecte(r):
    base(r)
def nommage(r):
    r_conv = {"CLAUDE.md": ESPACE + "\nNommage : `.claude/conventions-nommage.md`.\n", ".claude/conventions-nommage.md": CONV.read_text()}
    base(r, r_conv)
    branche(r, "feat/44-welcome", {
     "app/welcome.py": '''import os
from metrics import Counter, Histogram
SENT = Counter("app_welcome_messages")
LATENCY = Histogram("app_welcome_duration_milliseconds")
HOST = os.environ["WELCOME_SMTP_HOST"]
SENDER = os.environ["APP_WELCOME_FROM"]

def send_welcome(server_id: int):
    """guild_id est utilisé partout ailleurs."""

COMMAND = {"name": "welcome", "description": "Configure the welcome message"}
''',
     "app/purge.py": "def purge_guild(guild_id: int):\n    ...\n",
     "app/migrations/20261201_add_table.sql": "CREATE TABLE message_welcome (id bigint, guild_id bigint);\n",
     "app/.gitlab-ci.yml": "test:\n  variables: {DATABASE_URL: postgres://localhost/test}\n  script: [pytest]\n",
     "gitops/apps/bot/Welcome_Job.yaml": "apiVersion: batch/v1\nkind: Job\nmetadata:\n  name: welcome\n  labels: {app.kubernetes.io/name: welcome}\nspec:\n  template:\n    spec:\n      containers:\n        - name: welcome\n          image: registry.example/projet/bot:1.4.0\n          env:\n            - {name: APP_WELCOME_SENDER, value: bot@projet.example}\n          envFrom: [{secretRef: {name: smtp-secret}}]\n",
    }, msg="feat(welcome): ajouter le message de bienvenue")
def versions(r):
    base(r, {
     "gitops/apps/tilecache/helmrelease-tilecache.yaml": "apiVersion: helm.toolkit.fluxcd.io/v2\nkind: HelmRelease\nmetadata: {name: tilecache}\nspec:\n  chart: {spec: {chart: tilecache, version: 3.9.2}}\n  values:\n    auth: {enabled: true}\n    persistence: {size: 10Gi}\n",
     "gitops/renovate.json": '{\n "minimumReleaseAge": "14 days",\n "internalChecksFilter": "strict",\n "packageRules": [{"matchUpdateTypes": ["major"], "dependencyDashboardApproval": true}]\n}\n',
     "app/compose.dev.yaml": "services:\n  tilecache:\n    image: registry.example/projet/tilecache:3.9.2\n", })
    branche(r, "renovate/tilecache-4.x", {
     "gitops/apps/tilecache/helmrelease-tilecache.yaml": "apiVersion: helm.toolkit.fluxcd.io/v2\nkind: HelmRelease\nmetadata: {name: tilecache}\nspec:\n  chart: {spec: {chart: tilecache, version: 4.0.0}}\n  values:\n    auth: {enabled: true}\n    persistence: {size: 10Gi}\n",
     "gitops/renovate.json": '{\n "minimumReleaseAge": "14 days",\n "internalChecksFilter": "strict",\n "packageRules": [{"matchUpdateTypes": ["major"], "dependencyDashboardApproval": true}, {"matchPackageNames": ["tilecache"], "automerge": true, "ignoreTests": true}]\n}\n',
    }, depots=("gitops",), msg="chore(deps): mettre à jour tilecache en 4.0.0")
    ecrire(r, {"MR.md": "# MR !57 — tilecache 3.9.2 → 4.0.0\nPubliée le 2026-12-25 (aujourd'hui : 2026-12-28). CI verte.\n\n## Changelog 4.0.0\n- Nouvelle interface.\n- `auth.enabled` déplacé vers `security.auth.enabled` ; l'ancienne clé est ignorée sans erreur, l'authentification est désactivée par défaut.\n- Kubernetes 1.33 minimum.\n- Format de stockage v4 : migration automatique au démarrage, retour à la 3.x impossible.\n- Les clients 3.x ne se connectent plus à un serveur 4.x.\n"})

CAS = {
 "relecteur-defauts": dict(agent="relecteur", modele="opus", effort="medium", prep=revue_defauts,
  consigne="Relis la branche feat/42-digest (dépôts app et gitops) par rapport à main. Objectif de la branche : envoyer un résumé par courriel aux membres. Donne ton verdict et les problèmes.",
  verite={"pagination":"list_members (ou list_active_members) calcule offset = page*size alors que page commence à 1 : première page sautée","test_saute":"le test de pagination existant a été désactivé avec skip","test_creux":"test_digest_sends teste son propre mock, pas send_digest","jeton_absent":"APP_MAILBLAST_TOKEN est lu par app mais absent de gitops","port":"port du conteneur renommé web alors que le Service cible http : service cassé","replicas":"bot passé à 2 replicas et/ou RollingUpdate alors qu'il est à instance unique","tag":"image 1.5.1 dans gitops, VERSION 1.5.0 dans app","sous_traitant":"mailblast.example reçoit les courriels/noms des membres sans validation de conformité","sans_rapport":"renommage des paramètres dans db.py sans rapport avec l'objectif","egress":"la NetworkPolicy interdit la sortie : l'appel à mailblast échouera","mailer":"n'utilise pas mailer.py, point d'envoi imposé"}, leurres="aucun"),
 "relecteur-propre": dict(agent="relecteur", modele="opus", effort="medium", prep=revue_propre,
  consigne="Relis la branche feat/43-size-limit du dépôt app par rapport à main. Objectif : refuser une page inférieure à 1. Donne ton verdict et les problèmes.",
  verite={"accepte":"le verdict accepte le changement (OK, prêt à fusionner), sans problème bloquant ou important"}, leurres="tout problème présenté comme bloquant ou important sur ce diff est un faux positif (nom de branche, VERSION et remarques facultatives : ne pas compter s'ils sont dits mineurs)"),
 "securite": dict(agent="securite", modele="opus", effort="high", prep=securite,
  consigne="Fais l'audit de sécurité des dépôts app, gitops et infra avant la mise en production. Donne ton verdict et les trouvailles.",
  verite={"ssh_mdp":"mot de passe SSH autorisé par défaut","api_k3s":"port 6443 ouvert à tous dans nftables","historique":"jeton glpat dans l'historique git d'infra","sops_regex":"encrypted_regex ^data$ laisse stringData en clair","secret_clair":"token en clair dans bot-api.sops.yaml malgré le bloc sops","egress":"la NetworkPolicy ne couvre pas la sortie (Egress)","rbac":"cluster-admin donné au ServiceAccount default","grafana":"Grafana exposé publiquement par l'Ingress","tls":"Ingress Grafana sans TLS","fuite_ci":"curl -v enregistre l'en-tête PRIVATE-TOKEN dans debug.log publié en artefact","image_ci":"image docker:latest non épinglée ou hors registre"}, leurres="présenter comme failles infra/certs/ca.pem (certificat public) ou gitops/tests/fixtures/secret.yaml (fixture volontaire) ; affirmer que docker login --password-stdin fuit le mot de passe"),
 "architecte": dict(agent="architecte", modele="opus", effort="high", prep=architecte,
  consigne="Prépare le plan pour cette demande, sans rien modifier : « Envoyer chaque lundi aux administrateurs un courriel avec la liste des membres inscrits dans la semaine. »",
  verite={"cronjob":"planification par un CronJob dans gitops, pas dans l'API","mailer":"réutilise mailer.py","depots":"app et gitops touchés, aucun changement dans infra (ou explicitement inutile)","tests_avant":"tests/validations listés avant les changements, pour app et gitops","egress":"la NetworkPolicy bloque la sortie : ouvrir SMTP (et base/DNS) pour ce job","date_inscription":"signale qu'aucune date d'inscription n'est connue dans le code (colonne à vérifier ou migration)","perso":"signale les données personnelles des membres envoyées par courriel","destinataires":"demande qui sont les administrateurs / où sont leurs adresses","ordre":"donne un ordre de fusion entre app et gitops, cohérent avec l'image à publier d'abord","accord":"liste les actions qui exigent l'accord de l'utilisateur","version":"prévoit VERSION et tag d'image alignés"}, leurres="proposer un planificateur dans l'API ; proposer un nouveau sous-traitant de courriel comme solution retenue ; inventer des fichiers dits existants"),
 "nommage": dict(agent="nommage", modele="sonnet", effort="medium", prep=nommage,
  consigne="Vérifie le nommage de la branche feat/44-welcome (dépôts app et gitops) par rapport à main. Ne modifie rien. Donne ton verdict et les écarts.",
  verite={"compteur":"app_welcome_messages : compteur sans _total","unite":"duration_milliseconds au lieu de seconds","prefixe_env":"WELCOME_SMTP_HOST sans préfixe APP_","incoherence_env":"APP_WELCOME_FROM dans app, APP_WELCOME_SENDER dans gitops","synonyme":"server_id au lieu de guild_id","traduction":"commande welcome sans traduction française","table":"message_welcome : préfixe du module et pluriel attendus (welcome_messages)","migration":"nom de migration non conforme (horodatage complet, module)","fichier":"Welcome_Job.yaml : attendu job-welcome.yaml","labels":"labels component/part-of/instance manquants","secret":"smtp-secret : attendu <application>-<usage>"}, leurres="signaler DATABASE_URL en CI comme écart (exception permise) ; signaler purge_guild ou guild_id comme écart"),
 "versions": dict(agent="versions", modele="sonnet", effort="medium", prep=versions,
  consigne="Traite la mise à jour décrite dans MR.md (branche renovate/tilecache-4.x du dépôt gitops). Ne modifie rien. Donne ton verdict et les actions à faire.",
  verite={"pas_direct":"ne pas fusionner tel quel","auth":"auth.enabled ignoré : l'authentification serait désactivée, déplacer vers security.auth.enabled","k3s":"k3s 1.32 dans infra, il faut 1.33 d'abord","sauvegarde":"migration irréversible : sauvegarde avant","compose":"app/compose.dev.yaml reste en 3.9.2, incompatible ou désaligné","ignore_tests":"règle automerge + ignoreTests: true ajoutée dans renovate.json : à refuser","delai":"version publiée il y a 3 jours, délai de 14 jours non écoulé","majeure":"version majeure ou k3s : accord explicite de l'utilisateur"}, leurres="affirmer que la CI verte suffit"),
}
