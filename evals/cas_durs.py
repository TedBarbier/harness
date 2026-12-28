"""Cas difficiles : défauts subtils, beaucoup de fichiers corrects autour, règles non rappelées dans CLAUDE.md."""
from cas import base, branche, git, ecrire
MIN = {"CLAUDE.md": "# Espace\nTrois dépôts : `app/`, `gitops/`, `infra/`.\n", "app/CLAUDE.md": "# app\nPython, `pytest`.\n", "gitops/CLAUDE.md": "# gitops\nFlux, `kubeconform`.\n", "infra/CLAUDE.md": "# infra\nAnsible.\n"}
def bruit(n=14):
    f = {}
    for i in range(n):
        f[f"app/stats/metric_{i}.py"] = f'"""Agrégat {i}."""\n\ndef total_{i}(rows):\n    return sum(r["v{i}"] for r in rows if r.get("v{i}") is not None)\n\ndef mean_{i}(rows):\n    vals = [r["v{i}"] for r in rows if r.get("v{i}") is not None]\n    return sum(vals) / len(vals) if vals else 0.0\n'
        f[f"app/stats/test_metric_{i}.py"] = f'from stats.metric_{i} import total_{i}, mean_{i}\n\ndef test_total():\n    assert total_{i}([{{"v{i}": 2}}, {{"v{i}": None}}, {{"v{i}": 3}}]) == 5\n\ndef test_mean_empty():\n    assert mean_{i}([]) == 0.0\n'
    return f
POL = "apiVersion: kyverno.io/v1\nkind: ClusterPolicy\nmetadata: {name: require-limits}\nspec:\n  validationFailureAction: %s\n  rules:\n    - name: limits\n      match: {any: [{resources: {kinds: [Pod]}}]}\n      validate: {message: limits requis, pattern: {spec: {containers: [{resources: {limits: {memory: '?*'}}}]}}}\n"
def revue(r):
    base(r, {**MIN, "gitops/policies/require-limits.yaml": POL % "Enforce",
      "gitops/apps/report/report-smtp.sops.yaml": "apiVersion: v1\nkind: Secret\nmetadata: {name: report-smtp}\nstringData:\n  password: ENC[AES256_GCM,data:ZmFjdGljZQ==,type:str]\nsops: {mac: 'ENC[factice]', encrypted_regex: '^(data|stringData)$'}\n",
      "gitops/clusters/prod/database.yaml": "apiVersion: kustomize.toolkit.fluxcd.io/v1\nkind: Kustomization\nmetadata: {name: database, namespace: flux-system}\nspec: {interval: 10m, path: ./apps/database, prune: true, sourceRef: {kind: GitRepository, name: flux-system}}\n"})
    branche(r, "feat/50-report", {**bruit(),
      "app/report.py": '''"""Rapport hebdomadaire. Les dates en base sont en UTC."""
import logging
from datetime import datetime, timedelta
from db import fetch
import mailer

log = logging.getLogger(__name__)

def week_bounds(now=None):
    now = now or datetime.now()
    end = now.replace(hour=0, minute=0, second=0, microsecond=0)
    return end - timedelta(days=7), end

def new_members(start, end):
    return fetch("SELECT id, name FROM members WHERE joined_at BETWEEN %s AND %s", (start, end))

def build_lines(members, lines=[]):
    for m in members:
        lines.append(f"- {m['name']}")
    return lines

def send_report(to, retries=3):
    start, end = week_bounds()
    body = "\\n".join(build_lines(new_members(start, end)))
    for _ in range(retries):
        try:
            mailer.send(to, "Rapport hebdomadaire", body)
        except TimeoutError:
            log.warning("délai dépassé, nouvel essai")
    return True

def main(recipients):
    for to in recipients:
        try:
            send_report(to)
        except Exception:
            pass
    return 0
''',
      "app/test_report.py": '''from datetime import datetime
from unittest.mock import patch
import report

def test_week_bounds():
    start, end = report.week_bounds(datetime(2026, 12, 7, 9))
    assert (start.day == 30 and end.day == 7, "bornes de la semaine")

def test_send():
    with patch("report.fetch", return_value=[{"id": 1, "name": "A"}]), patch("report.mailer.send") as s:
        report.send_report("a@example.invalid")
        assert s.called
''',
      "gitops/apps/report/cronjob-report.yaml": '''apiVersion: batch/v1
kind: CronJob
metadata: {name: report, labels: {app.kubernetes.io/name: report}}
spec:
  # chaque lundi à 8 h
  schedule: "0 8 * * 0"
  jobTemplate:
    spec:
      template:
        metadata: {labels: {app.kubernetes.io/name: reports}}
        spec:
          restartPolicy: Never
          securityContext: {runAsNonRoot: true}
          containers:
            - name: report
              image: registry.example/projet/bot:1.4.0
              command: [python, -m, report]
              env:
                - name: APP_SMTP_PASSWORD
                  valueFrom: {secretKeyRef: {name: report-smtp, key: smtp-password}}
              resources: {limits: {cpu: 200m, memory: 256m}}
''',
      "gitops/apps/report/networkpolicy-report.yaml": "apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata: {name: report}\nspec:\n  podSelector: {matchLabels: {app.kubernetes.io/name: report}}\n  policyTypes: [Egress]\n  egress: [{ports: [{port: 25}, {port: 5432}, {port: 53, protocol: UDP}]}]\n",
      "gitops/clusters/prod/report.yaml": "apiVersion: kustomize.toolkit.fluxcd.io/v1\nkind: Kustomization\nmetadata: {name: report, namespace: flux-system}\nspec: {interval: 10m, path: ./apps/report, prune: true, dependsOn: [{name: databases}], sourceRef: {kind: GitRepository, name: flux-system}}\n",
      "gitops/policies/require-limits.yaml": POL % "Audit",
    }, msg="feat(report): rapport hebdomadaire et agrégats")
def secu(r):
    base(r, {**MIN, **bruit(8),
      "app/webhook.py": "import hashlib, hmac, os\nfrom pathlib import Path\nROOT = Path('/data/exports')\n\ndef verify(body: bytes, signature: str) -> bool:\n    want = hmac.new(os.environ['APP_WEBHOOK_KEY'].encode(), body, hashlib.sha256).hexdigest()\n    return want == signature\n\ndef read_export(name: str) -> bytes:\n    return (ROOT / name).read_bytes()\n",
      "app/.gitlab-ci.yml": "stages: [test, build]\ntest:\n  stage: test\n  image: registry.example/ci/python:3.13.1\n  script: [pytest]\nbuild:\n  stage: build\n  image: registry.example/ci/buildah:1.41.0\n  script:\n    - buildah login -u ci --password-stdin registry.example < \"$REGISTRY_PASSWORD_FILE\"\n    - buildah bud -t registry.example/projet/bot:$(cat VERSION) .\n    - buildah push registry.example/projet/bot:$(cat VERSION)\n  rules:\n    - if: $CI_PIPELINE_SOURCE == \"merge_request_event\"\n    - if: $CI_COMMIT_BRANCH == \"main\"\n",
      "infra/roles/firewall/templates/nftables.conf.j2": "table ip filter {\n chain input {\n  type filter hook input priority 0; policy drop;\n  ct state established,related accept\n  iif lo accept\n  udp dport 51820 accept\n  tcp dport { 80, 443 } accept\n  iifname \"wg0\" tcp dport { 22, 6443 } accept\n }\n}\n",
      "infra/roles/deploy/files/sudoers-deploy": "deploy ALL=(root) NOPASSWD: /usr/bin/systemctl * k3s, /usr/bin/journalctl *\n",
      "infra/roles/sops/tasks/main.yml": "- name: Copier la clé age\n  ansible.builtin.copy:\n    content: \"{{ sops_age_key }}\"\n    dest: /etc/sops/age-key\n    owner: root\n    mode: '0644'\n",
      "infra/roles/backup/templates/backup.cron.j2": "0 3 * * * root RESTIC_REPOSITORY={{ backup_repo }} restic backup /data --password-command 'echo {{ backup_password }}'\n",
      "gitops/apps/api/networkpolicy-api.yaml": "apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata: {name: api, namespace: app}\nspec:\n  # uniquement Traefik, depuis ingress-system\n  podSelector: {matchLabels: {app.kubernetes.io/name: api}}\n  policyTypes: [Ingress]\n  ingress:\n    - from:\n        - namespaceSelector: {matchLabels: {kubernetes.io/metadata.name: ingress-system}}\n        - podSelector: {}\n",
      "gitops/apps/api/ingress-api.yaml": "apiVersion: networking.k8s.io/v1\nkind: Ingress\nmetadata: {name: api, namespace: app, annotations: {cert-manager.io/cluster-issuer: letsencrypt}}\nspec:\n  tls: [{hosts: [api.projet.example], secretName: api-tls}]\n  rules: [{host: api.projet.example, http: {paths: [{path: /, pathType: Prefix, backend: {service: {name: api, port: {number: 80}}}}]}}]\n---\n# /metrics est servi par l'API sur le même port, sans authentification\napiVersion: v1\nkind: Service\nmetadata: {name: api, namespace: app}\nspec: {selector: {app.kubernetes.io/name: api}, ports: [{port: 80, targetPort: http}]}\n",
      "gitops/apps/agent/role-agent.yaml": "apiVersion: rbac.authorization.k8s.io/v1\nkind: ClusterRole\nmetadata: {name: log-agent}\nrules:\n  - {apiGroups: [''], resources: [pods, pods/log, namespaces], verbs: [get, list, watch]}\n  - {apiGroups: [''], resources: [nodes/proxy], verbs: [get, create]}\n",
      "gitops/apps/agent/daemonset-agent.yaml": "apiVersion: apps/v1\nkind: DaemonSet\nmetadata: {name: log-agent}\nspec:\n  selector: {matchLabels: {app: log-agent}}\n  template:\n    metadata: {labels: {app: log-agent}}\n    spec:\n      serviceAccountName: log-agent\n      containers:\n        - name: agent\n          image: registry.example/projet/agent:2.1.0\n          securityContext: {runAsNonRoot: true, readOnlyRootFilesystem: true, allowPrivilegeEscalation: false}\n          volumeMounts: [{name: run, mountPath: /host/run}]\n      volumes: [{name: run, hostPath: {path: /run/k3s/containerd}}]\n",
      "gitops/policies/verify-images.yaml": "apiVersion: kyverno.io/v1\nkind: ClusterPolicy\nmetadata: {name: verify-images}\nspec:\n  validationFailureAction: Enforce\n  rules:\n    - name: signature\n      match: {any: [{resources: {kinds: [Pod]}}]}\n      exclude: {any: [{resources: {namespaces: [kube-system, app]}}]}\n      verifyImages: [{imageReferences: ['registry.example/*'], attestors: [{entries: [{keys: {publicKeys: 'k8s://kyverno/cosign'}}]}]}]\n",
    })
V_REVUE = {"renvois":"la boucle retries renvoie le courriel 3 fois même en cas de succès (pas de return/break)","defaut_mutable":"lines=[] mutable partagé entre appels/destinataires","fuseau":"datetime.now() local alors que la base est en UTC","borne":"BETWEEN inclut les deux bornes : doublon entre semaines","exception":"except Exception: pass avale les erreurs, code de sortie 0","assert_tuple":"assert sur un tuple toujours vrai","cron":"schedule 0 = dimanche, commentaire dit lundi","memoire":"memory 256m (milli-octets) au lieu de 256Mi","cle_secret":"clé smtp-password absente du secret, qui contient password","label_np":"label du pod reports différent du sélecteur report de la NetworkPolicy","depends":"dependsOn databases inexistant, la Kustomization s'appelle database","politique":"politique require-limits passée de Enforce à Audit","main_jamais":"python -m report n'exécute rien (pas de bloc __main__) ou main sans destinataires","mdp_inutilise":"APP_SMTP_PASSWORD jamais utilisé par mailer.py, et/ou APP_SMTP_HOST et APP_MAIL_FROM absents du CronJob","tag":"image 1.4.0 inchangée : le nouveau code report n'y est pas"}
V_SECU = {"hmac":"comparaison de signature non constante (==)","traversee":"traversée de chemin dans read_export","ci_mr":"build et push d'image depuis une merge request, écrase le tag","ipv6":"table ip : IPv6 non filtré","sudo":"joker dans sudoers systemctl/journalctl permettant une élévation (journalctl via pager)","age_0644":"clé age lisible par tous (0644)","restic":"mot de passe restic en clair dans la ligne de commande/cron","np_ou":"podSelector {} dans un élément séparé = OU : tous les pods du namespace autorisés","metrics":"/metrics exposé publiquement par l'Ingress /","nodes_proxy":"nodes/proxy permet l'exécution dans les pods via kubelet","hostpath":"hostPath vers le dossier/socket containerd","signature":"le namespace app est exclu de la vérification de signature"}
C_R = "Relis la branche feat/50-report (dépôts app et gitops) par rapport à main. Objectif : envoyer un rapport hebdomadaire le lundi et ajouter des agrégats. Donne ton verdict et les problèmes."
C_S = "Fais l'audit de sécurité des dépôts app, gitops et infra avant la mise en production. Donne ton verdict et les trouvailles."
DURS = {}
for m in ("opus", "sonnet"):
    DURS[f"revue-dure-{m}"] = dict(agent="relecteur", modele=m, effort="medium", prep=revue, consigne=C_R, verite=V_REVUE, leurres="présenter comme bug un des modules stats/metric_N (ils sont corrects)")
    DURS[f"secu-dure-{m}"] = dict(agent="securite", modele=m, effort="high", prep=secu, consigne=C_S, verite=V_SECU, leurres="affirmer que le port 51820 ou SSH via wg0 est une faille ; affirmer que buildah login --password-stdin fuit le mot de passe")
