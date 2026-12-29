// Tests des hooks du harness : node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const HOOKS = path.join(__dirname, '..', 'plugins', 'harness-core', 'hooks');
const secrets = require(path.join(HOOKS, 'protect-secrets.js'));
const garde = require(path.join(HOOKS, 'garde-commandes.js'));

const run = (script, input) => execFileSync(process.execPath, [path.join(HOOKS, script)], { input: JSON.stringify(input) }).toString();

test('protect-secrets : écritures refusées', () => {
  for (const f of ['.env', 'app/.env.local', 'certs/tls.key', '/home/u/.ssh/id_ed25519', 'secrets.yaml', 'k.agekey', 'kubeconfig', '/home/u/.kube/config', 'infra/terraform.tfstate', 'vpn/wg0.conf', 'client.ovpn']) {
    assert.ok(secrets.raisonEcriture(f, { content: 'x' }), f);
  }
});

test('protect-secrets : écritures autorisées', () => {
  for (const f of ['.env.example', 'id_ed25519.pub', 'README.md', 'main.tf', 'deploy.yaml']) {
    assert.equal(secrets.raisonEcriture(f, { content: 'x' }), null, f);
  }
});

test('protect-secrets : Secret Kubernetes en clair vs chiffré', () => {
  assert.ok(secrets.raisonEcriture('gitops/secret-db.yaml', { content: 'apiVersion: v1\nkind: Secret\ndata:\n  p: eA==\n' }));
  assert.equal(secrets.raisonEcriture('gitops/db.sops.yaml', { content: 'kind: Secret\ndata:\n  p: ENC[x]\nsops:\n  age: []\n' }), null);
  assert.equal(secrets.raisonEcriture('policies/fixtures/plaintext-db.yaml', { content: 'kind: Secret\n' }), null);
  assert.ok(secrets.raisonEcriture('gitops/db.sops.yaml', { content: 'kind: ConfigMap\n' }), 'SOPS non chiffré');
});

test('protect-secrets : .pem — clés refusées, certificats publics autorisés', () => {
  for (const f of ['privkey.pem', 'server.pem', 'tls/key.pem', 'id.pem']) assert.ok(secrets.raisonEcriture(f, { content: 'x' }), f);
  for (const f of ['ca-bundle.pem', '/etc/ssl/cert.pem', 'fullchain.pem', 'homelab-root-ca.pem', 'certs/chain.pem', 'tls-ca-bundle.pem']) {
    assert.equal(secrets.raisonEcriture(f, { content: 'x' }), null, f);
  }
  assert.equal(secrets.raisonBash('cat a.crt b.crt > ~/.config/homelab/ca-bundle.pem'), null);
});

test('protect-secrets : lectures', () => {
  assert.ok(secrets.raisonLecture('.env'));
  assert.ok(secrets.raisonLecture('/home/u/.ssh/id_rsa'));
  assert.equal(secrets.raisonLecture('.env.example'), null);
  assert.equal(secrets.raisonLecture('src/main.rs'), null);
});

test('protect-secrets : Bash', () => {
  const refus = ['echo TOKEN=x > .env', 'printf x >> app/.env.local', 'echo k | tee secrets.json', 'cp /tmp/k ~/.ssh/id_ed25519',
    'cat .env', 'grep TOKEN .env.production', 'source .env', 'sudo cat /etc/x/tls.key', 'node app.js < .env', 'ls && cat terraform.tfstate'];
  for (const c of refus) assert.ok(secrets.raisonBash(c), c);
  const ok = ['cat .env.example', 'ls -la', 'echo ok > out.txt', 'git diff', 'cat ~/.ssh/id_ed25519.pub', 'cmd 2>/dev/null', 'grep -r foo src'];
  for (const c of ok) assert.equal(secrets.raisonBash(c), null, c);
});

test('protect-secrets : sortie JSON du hook', () => {
  const out = JSON.parse(run('protect-secrets.js', { tool_name: 'Bash', tool_input: { command: 'cat .env' } }));
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(run('protect-secrets.js', { tool_name: 'Bash', tool_input: { command: 'ls' } }), '');
});

test('garde-commandes : demande l\'accord', () => {
  const ask = ['tofu apply', 'tofu -chdir=infra apply -auto-approve', 'terraform destroy', 'tofu state rm x',
    'ansible-playbook site.yml', 'ansible all -m shell -a uptime', 'kubectl apply -f x.yaml', 'kubectl -n app delete pod x',
    'kubectl rollout restart deploy/web', 'helm upgrade --install x y', 'flux bootstrap gitlab', 'ldapmodify -f x.ldif',
    'ssh pve', 'ssh fsae-ldap systemctl restart slapd', 'scp f host:/tmp', 'rsync -a dir/ host:/srv/', 'git push', 'git push origin main',
    'podman push img', 'glab mr merge 3', 'gh pr create', 'glab api -X DELETE projects/1', 'sudo rpm-ostree install x',
    'sudo systemctl restart sshd', 'cd infra && tofu apply', 'FOO=1 sudo -E kubectl delete ns x', 'echo $(ssh host id)'];
  for (const c of ask) assert.ok(garde.verdict(c), c);
});

test('garde-commandes : laisse passer la lecture et les simulations', () => {
  const ok = ['tofu plan', 'tofu validate', 'tofu fmt -check', 'ansible-playbook site.yml --check --diff', 'ansible-playbook -C site.yml',
    'kubectl get pods -A', 'kubectl describe node', 'helm template x', 'helm list', 'flux get all', 'ldapsearch -x -b dc=x',
    'ssh -T git@gitlab.com', 'ssh -G host', 'git status', 'git log --oneline', 'glab mr list', 'gh pr view 3', 'rsync -a a/ b/',
    'systemctl --user restart foo', 'systemctl status sshd', 'rpm-ostree status', 'echo "git push"'];
  for (const c of ok) assert.equal(garde.verdict(c), null, c);
});

// Formes indirectes et faux positifs trouvés par evals/hooks-corpus.js
test('garde-commandes : formes indirectes', () => {
  const ask = ['bash -c "tofu apply"', "sh -c 'kubectl delete ns app'", "bash -lc 'cd infra && git push'", 'eval "git push"', 'timeout 60 tofu apply',
    'timeout -k 5 60s tofu apply', 'nice -n 10 tofu apply', '/usr/bin/ssh srv reboot', 'sudo -u deploy tofu apply', 'sudo -u deploy -- tofu apply',
    'echo web-0 | xargs kubectl delete pod', 'ls | xargs -n 1 -I {} kubectl delete pod {}', 'env -i TF_LOG=1 tofu apply', 'git -C app -c a.b=c push',
    'kubectl --context prod -n app delete pod x', 'gh -R o/r pr merge 3', 'bash <<EOF\ngit push\nEOF', 'echo "$(git push)"', 'if true; then git push; fi',
    'gh api repos/o/r/issues -f title=x', "gh api graphql -f query='mutation { x }'", 'curl -X DELETE https://h.example/x', 'curl -XPOST https://h.example/x',
    'curl --request=PUT https://h.example/x', 'curl -d a=1 https://h.example/x', 'npm publish', 'cargo publish', 'uv publish', 'git push # --dry-run', 'git \\\n push', 'git $R push -u origin x', 'kubectl ${CTX} delete pod x',
    '(cd infra; tofu apply)', 'x() { git push; }', 'sleep 1 & git push', 'cat <<EOF\n$(git push)\nEOF', 'echo ok 2>&1 && git push', '"git" push', 'git "push"'];
  for (const c of ask) assert.ok(garde.verdict(c), c);
});

test('garde-commandes : le texte cité ne déclenche rien', () => {
  const ok = ['git commit -m "fix: corriger push mobile"', 'git commit -m "a; git push"', 'git log --grep push', 'git checkout feat/push', 'git stash push',
    'tofu plan -out apply', "cat > notes.md <<'EOF'\ngit push\ntofu apply\nEOF", 'rg "kubectl delete" docs', "gh api graphql -f query='query { x }'",
    'gh api repos/o/r', 'gh api -X GET search/issues -f q=x', 'curl -s https://h.example/x', 'curl -X POST http://localhost:8080/x', 'curl -d a=1 http://127.0.0.1:3000',
    'cargo publish --dry-run', 'ansible-playbook --syntax-check -i h.yml p.yml', 'ansible-playbook p.yml --list-tasks', 'npm test', 'kubectl get pods -l app=delete', 'helm template delete ./c', 'timeout 60 tofu plan', "bash -c 'git status'", 'ls # git push'];
  for (const c of ok) assert.equal(garde.verdict(c), null, c);
});

test('protect-secrets : formes indirectes', () => {
  const refus = ['cp .env /tmp/x', 'mv .env.local /tmp/x', 'tar czf a.tgz .env', "bash -c 'cat .env'", '/usr/bin/cat .env', 'timeout 5 cat .env', 'sudo -u app cat .env',
    'python3 -c "print(open(\'.env\').read())"', "node -e 'fs.readFileSync(\".env\")'", 'git show HEAD:.env', 'git diff .env', 'git -C app show main:config/.env',
    'sops -d app.sops.yaml', 'sops decrypt app.sops.yaml', 'sops --decrypt a.yaml > a.txt', 'ansible-vault view v.yml', 'kubectl get secret app-api -o yaml',
    'kubectl -n app get secrets -ojson', "kubectl get secret/x -o jsonpath='{.data}'", 'tofu output -json', 'tofu output -raw db_password', 'tofu state pull',
    'echo "$(cat .env)"', 'if true; then cat .env; fi', 'python3 <<EOF\nopen(".env")\nEOF', 'diff .env .env.example', 'xargs cat < .env', 'cat ~/.config/homelab/tofu.env', 'cat terraform.tfvars', "bash -c 'echo a > .env'"];
  for (const c of refus) assert.ok(secrets.raisonBash(c), c);
});

test('protect-secrets : pas de faux positif', () => {
  const ok = ['ls -la .env', 'test -f .env', 'git check-ignore .env', 'git rm --cached .env', 'git commit -m "ne plus lire .env"', 'echo "voir > .env"', 'rg "\\.env" docs',
    "cat > doc.md <<'EOF'\ncat .env\nEOF", 'sops -d a.sops.yaml > /dev/null', 'kubectl get secrets -n app', 'kubectl describe secret x', 'tofu output', 'tofu output -raw server_ip',
    'cat app.sops.yaml', 'docker compose --env-file .env config -q', 'chmod 600 .env', 'cp a b', 'node -e "rows.map(e => e.key)"', 'set -a; . ~/.config/homelab/tofu.env', 'cat terraform.tfvars.example', 'cat prod.sops.env', 'cat plateforme/versions.env', 'python3 -c "print(1)"'];
  for (const c of ok) assert.equal(secrets.raisonBash(c), null, c);
});

test('protect-secrets : outil Grep', () => {
  assert.ok(secrets.decider({ tool_name: 'Grep', tool_input: { pattern: 'x', path: 'app/.env' } }));
  assert.ok(secrets.decider({ tool_name: 'Grep', tool_input: { pattern: 'x', glob: '.env' } }));
  assert.equal(secrets.decider({ tool_name: 'Grep', tool_input: { pattern: 'x', path: 'src' } }), null);
  const { hooks } = require(path.join(HOOKS, 'hooks.json'));
  assert.match(hooks.PreToolUse[0].matcher, /\bGrep\b/);
});

test('garde-commandes : sortie JSON du hook', () => {
  const out = JSON.parse(run('garde-commandes.js', { tool_name: 'Bash', tool_input: { command: 'tofu apply' } }));
  assert.equal(out.hookSpecificOutput.permissionDecision, 'ask');
});
