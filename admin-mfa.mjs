export function initAdminMfa(auth, panel, { login = false } = {}) {
  if (!panel) return () => {};
  const add = panel.querySelector('[data-mfa-add]');
  const form = panel.querySelector('form');
  const verify = panel.querySelector('[data-mfa-verify]');
  const code = form.elements.code;
  const factors = form.elements.factor;
  const qr = panel.querySelector('img');
  const status = panel.querySelector('[role="status"]');
  const submit = form.querySelector('button');
  const cancel = panel.querySelector('[data-mfa-cancel]');
  let revision = 0;
  let factorId;

  let enrolling = false;

  function reset() {
    revision++;
    factorId = undefined;
    factors.replaceChildren();
    factors.parentElement.hidden = true;
    enrolling = false;
    verify.hidden = true;
    form.reset();
    form.hidden = true;
    qr.removeAttribute('src');
    qr.hidden = true;
    add.disabled = login;
    submit.disabled = false;
    if (cancel) cancel.hidden = true;
    status.textContent = '';
  }

  function requireData({data, error}) {
    if (error) throw error;
    if (!data) throw Error('MFA request failed');
    return data;
  }

  async function refreshFactors(message) {
    reset();
    if (!panel.open) return;
    const current = revision;
    try {
      const {totp} = requireData(await auth.mfa.listFactors());
      if (current !== revision) return;
      factors.replaceChildren(...totp.map((factor, index) => new Option(factor.friendly_name || `Application ${index + 1}`, factor.id)));
      verify.hidden = !totp.length;
      add.hidden = login && totp.length > 0;
      add.disabled = false;
      if (login && totp.length) {
        verify.onclick();
        return;
      }
      const count = totp.length
        ? `${totp.length} application(s) d’authentification associée(s).`
        : 'Aucune application d’authentification associée.';
      status.textContent = message ? `${message} ${count}` : count;
    } catch {
      if (current === revision) {
        status.textContent = [message, 'Impossible de charger la liste des applications.'].filter(Boolean).join(' ');
      }
    }
  }

  panel.addEventListener('toggle', () => void refreshFactors());
  if (cancel) cancel.onclick = () => void refreshFactors();
  code.addEventListener('input', () => { code.value = code.value.replace(/\D/g, ''); });

  verify.onclick = () => {
    factorId = undefined;
    factors.parentElement.hidden = factors.options.length < 2;
    form.hidden = false;
    verify.hidden = true;
    add.disabled = true;
    status.textContent = 'Saisissez le code à six chiffres de l’application choisie.';
    code.focus();
  };

  add.onclick = async () => {
    const current = ++revision;
    add.disabled = true;
    verify.hidden = true;
    status.textContent = 'Préparation du code QR…';
    try {
      // An unfinished enrollment can keep its name reserved after a reload.
      const friendlyName = `Application KM16 ${crypto.randomUUID()}`;
      const factor = requireData(await auth.mfa.enroll({
        factorType: 'totp',
        issuer: 'KM16',
        friendlyName,
      }));
      if (current !== revision) return;
      factorId = factor.id;
      enrolling = true;
      qr.src = factor.totp.qr_code;
      qr.hidden = false;
      if (cancel) cancel.hidden = false;
      form.hidden = false;
      status.textContent = 'Scannez le code QR avec votre application, puis saisissez le code à six chiffres.';
      code.focus();
    } catch {
      if (current !== revision) return;
      add.disabled = false;
      verify.hidden = !factors.options.length;
      status.textContent = 'Impossible de préparer le code QR. Réessayez l’association.';
    }
  };

  form.onsubmit = async event => {
    event.preventDefault();
    const selectedFactor = enrolling ? factorId : factors.value;
    if (!selectedFactor || submit.disabled) return;
    const current = revision;
    submit.disabled = true;
    if (cancel) cancel.disabled = true;
    status.textContent = 'Vérification du code en cours…';
    let timer;
    try {
      const result = await Promise.race([
        auth.mfa.challengeAndVerify({factorId: selectedFactor, code: code.value}),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Object.assign(Error('MFA timeout'), {code: 'km16_timeout'})), 12000);
        }),
      ]);
      requireData(result);
      if (current !== revision) return;
      if (enrolling && !login) {
        await refreshFactors('Nouvel appareil validé.');
      } else {
        reset();
        status.textContent = 'Session vérifiée par double authentification.';
      }
    } catch (error) {
      if (current !== revision) return;
      code.value = '';
      if (error?.code === 'km16_timeout') {
        status.textContent = 'La vérification prend trop de temps. Fermez puis rouvrez Double authentification pour voir si le nouvel appareil a été ajouté.';
      } else if (['mfa_factor_not_found', 'mfa_ip_address_mismatch'].includes(error?.code)) {
        status.textContent = 'Cette association ne peut plus être validée. Recommencez avec un nouveau code QR.';
      } else {
        status.textContent = enrolling
          ? 'Vérification refusée. Utilisez les six chiffres de la nouvelle entrée KM16 créée en scannant ce code QR.'
          : 'Code refusé ou expiré. Saisissez le code actuel de votre application.';
      }
      code.focus();
    } finally {
      clearTimeout(timer);
      if (current === revision) submit.disabled = false;
      if (cancel) cancel.disabled = false;
    }
  };

  return () => {
    panel.open = false;
    if (login) panel.hidden = true;
    reset();
  };
}

export function createConsoleMfa(auth, before) {
  const panel = document.createElement('details');
  panel.className = 'panel';
  panel.hidden = true;
  panel.innerHTML = `<summary>Deuxième étape de connexion</summary>
    <p role="status"></p>
    <button type="button" data-mfa-add>Associer une application</button>
    <button type="button" data-mfa-verify hidden>Vérifier cette session</button>
    <p><img hidden alt="Code QR à scanner avec votre application d’authentification" width="200" height="200"></p>
    <form hidden>
      <label hidden>Application associée <select name="factor"></select></label>
      <label>Code à six chiffres <input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" required></label>
      <button type="submit">Vérifier le code</button>
    </form>
    <button type="button" data-mfa-logout>Se déconnecter</button>`;
  before.before(panel);
  const reset = initAdminMfa(auth, panel, {login: true});
  panel.querySelector('[data-mfa-logout]').onclick = () => auth.signOut();
  return {
    reset,
    show() {
      if (!panel.hidden) return;
      panel.hidden = false;
      panel.open = true;
    },
  };
}

export async function hasConsoleMfa(auth, session) {
  try {
    const {data, error} = await auth.mfa.getAuthenticatorAssuranceLevel(session.access_token);
    return !error && data?.currentLevel === 'aal2';
  } catch {
    return false;
  }
}
