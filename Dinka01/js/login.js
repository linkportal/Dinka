/* Autenticação na tela de entrada. */
(function () {
  const form = document.getElementById('login-form');
  const error = document.getElementById('login-error');

  // Acesso direto (desenvolvimento): botão só aparece fora de
  // produção; em produção some e a senha é exigida.
  const botaoDireto = document.getElementById('acesso-direto');
  fetch('/api/modo').then((r) => r.json()).then((modo) => {
    if (modo.acessoDireto) botaoDireto.hidden = false;
  }).catch(() => {});
  botaoDireto.addEventListener('click', async function () {
    error.hidden = true;
    botaoDireto.disabled = true;
    try {
      const response = await fetch('/api/acesso-direto', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: '{}'
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.erro || 'Acesso direto recusado.');
      window.location.href = '/';
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
      botaoDireto.disabled = false;
    }
  });

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    error.hidden = true;
    const button = form.querySelector('button[type=submit]');
    button.disabled = true;
    button.textContent = 'Entrando...';
    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({
          email: form.email.value.trim(),
          password: form.password.value
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Não foi possível entrar.');
      window.location.href = '/';
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
      button.disabled = false;
      button.textContent = 'Entrar no sistema';
    }
  });
})();
