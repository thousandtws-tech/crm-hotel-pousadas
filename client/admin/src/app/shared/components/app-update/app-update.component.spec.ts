import { hasUnsavedWork } from './app-update.component';

describe('proteção de trabalho em andamento', () => {
  it('bloqueia recarga durante formulários alterados, modais ou digitação', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    try {
      expect(hasUnsavedWork(document)).toBe(false);
      parent.innerHTML = '<form class="ng-dirty"></form>';
      expect(hasUnsavedWork(document)).toBe(true);
      parent.innerHTML = '<div class="cdk-overlay-pane"></div>';
      expect(hasUnsavedWork(document)).toBe(true);
      parent.innerHTML = '<input type="text">';
      parent.querySelector('input')!.focus();
      expect(hasUnsavedWork(document)).toBe(true);
      parent.innerHTML = '<button type="button">Seguro</button>';
      parent.querySelector('button')!.focus();
      expect(hasUnsavedWork(document)).toBe(false);
    } finally { parent.remove(); }
  });
});
