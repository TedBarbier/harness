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

test('garde-commandes : sortie JSON du hook', () => {
  const out = JSON.parse(run('garde-commandes.js', { tool_name: 'Bash', tool_input: { command: 'tofu apply' } }));
  assert.equal(out.hookSpecificOutput.permissionDecision, 'ask');
});
