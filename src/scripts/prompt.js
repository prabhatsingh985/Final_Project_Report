// Native dialogs trap focus and restore it when dismissed. Keep all file and
// draft text out of HTML, and make every dismissal different from confirmation.
const dialog = document.getElementById('prompt');
const secondary = document.getElementById('prompt-secondary');
const action = document.getElementById('prompt-action');
dialog.addEventListener('click', event => {
  if (event.target === dialog) dialog.close('cancel');
});

export function ask({ title, message, actionLabel, secondaryLabel = 'Cancel', kind = 'warning', items = [] }) {
  dialog.dataset.kind = kind;
  document.getElementById('prompt-title').textContent = title;
  document.getElementById('prompt-description').textContent = message;
  document.getElementById('prompt-items').replaceChildren(...items.map(text => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  }));
  secondary.hidden = !secondaryLabel;
  secondary.textContent = secondaryLabel;
  action.textContent = actionLabel;
  dialog.returnValue = 'cancel';
  dialog.showModal();
  (secondaryLabel ? secondary : action).focus({ preventScroll: true });
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true });
  });
}

export function notice(title, message) {
  return ask({ title, message, actionLabel: 'Got it', secondaryLabel: '' });
}

export async function confirmRemoval(label) {
  const answer = await ask({
    kind: 'remove',
    title: `Remove ${label}?`,
    message: 'This will delete its text and images from your draft. You can’t undo this step.',
    actionLabel: 'Remove',
  });
  return answer === 'confirm';
}
