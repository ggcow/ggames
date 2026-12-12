const button = document.querySelector('#preview-motion');
if (button instanceof HTMLButtonElement) {
  let on = false;
  button.addEventListener('click', () => {
    on = !on;
    document.documentElement.classList.toggle('preview-motion', on);
    button.setAttribute('aria-pressed', String(on));
    button.textContent = on ? 'Arrêter les aperçus' : 'Animer les aperçus';
  });
}
