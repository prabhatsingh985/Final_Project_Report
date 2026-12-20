import { ask } from './prompt.js';

// Keep edits in the dialog until Save. Moving a row moves its stable key,
// so renamed chapters and even duplicate titles keep their own content.
export function editChapters(chapters) {
  const dialog = document.getElementById('chapters-dialog');
  const list = dialog.querySelector('ol');
  const add = dialog.querySelector('#add-chapter');
  const addSdg = dialog.querySelector('#add-sdg');
  const format = window.CustomFormat;
  let result = null;

  function renumber() {
    Array.from(list.children).forEach((row, index) => {
      const number = index + 1;
      row.querySelector('span').textContent = number;
      row.querySelector('textarea').setAttribute('aria-label', `Chapter ${number} title`);
      const buttons = row.querySelectorAll('button');
      buttons[0].disabled = index === 0;
      buttons[1].disabled = index === list.childElementCount - 1;
      buttons[0].setAttribute('aria-label', `Move chapter ${number} up`);
      buttons[1].setAttribute('aria-label', `Move chapter ${number} down`);
      buttons[2].setAttribute('aria-label', `Delete chapter ${number}`);
    });
    addSdg.hidden = !!list.querySelector('[data-key="sdg"]');
  }

  function append({ key, title }) {
    const row = document.getElementById('chapter-row').content.firstElementChild.cloneNode(true);
    row.dataset.key = key;
    const input = row.querySelector('textarea');
    input.defaultValue = title;
    input.oninput = () => input.setCustomValidity('');
    const [up, down, remove] = row.querySelectorAll('button');
    function move(before, button) {
      list.insertBefore(row, before);
      renumber();
      (button.disabled ? input : button).focus();
      row.scrollIntoView({ block: 'nearest' });
    }
    up.onclick = () => move(row.previousElementSibling, up);
    down.onclick = () => move(row.nextElementSibling.nextElementSibling, down);
    remove.onclick = () => {
      const next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      renumber();
      (next?.querySelector('textarea') || add).focus();
    };
    list.append(row);
    return input;
  }

  list.replaceChildren();
  chapters.forEach(append);
  renumber();
  function addRow(chapter) {
    const input = append(chapter);
    renumber();
    input.focus();
    input.scrollIntoView({ block: 'nearest' });
  }
  add.onclick = () => addRow({ key: format.uid(), title: '' });
  addSdg.onclick = () => addRow({ key: 'sdg', title: format.SDG_TITLE });
  dialog.querySelectorAll('[data-cancel]').forEach(button => button.onclick = () => dialog.close());
  dialog.querySelector('form').onsubmit = async event => {
    event.preventDefault();
    const outline = [];
    for (const row of list.children) {
      const input = row.querySelector('textarea');
      // A pasted heading may already include its old chapter number.
      const title = input.value === input.defaultValue ? input.value : input.value.replace(/\s+/g, ' ').trim()
        .replace(/^(?:chapter\s+\d+\s*[:.\-–—]?|\d+[.)])\s+(?=\S)/i, '');
      if (!title) {
        input.setCustomValidity('Enter a chapter title or delete this row.');
        input.reportValidity();
        return;
      }
      outline.push({ key: row.dataset.key, title });
    }
    const removed = chapters.filter(c => !outline.some(item => item.key === c.key));
    if (removed.length) {
      const label = removed.length === 1 ? 'Delete chapter' : `Delete ${removed.length} chapters`;
      const answer = await ask({
        kind: 'remove', title: label + '?', items: removed.map(c => c.title),
        message: 'Saving will permanently remove the listed chapters and all their text and images from this draft.',
        actionLabel: 'Delete and save', secondaryLabel: 'Keep editing',
      });
      if (answer !== 'confirm') return;
    }
    result = outline;
    dialog.close();
  };
  dialog.showModal();
  list.parentElement.scrollTop = 0;
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(result), { once: true }));
}
