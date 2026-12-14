chrome.storage.session.get('connected', ({ connected }) => {
  document.getElementById('s').textContent = connected ? '🟢 Conectado ao Maus' : '⚪ Esperando o Maus (abra uma conversa no Maus)';
});
