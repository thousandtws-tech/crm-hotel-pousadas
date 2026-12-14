import { noitesCobradas } from './reserva-detail.store';

describe('diárias no check-out', () => {
  it('usa as duas noites reservadas mesmo quando check-in e check-out ocorrem no mesmo dia', () => {
    expect(noitesCobradas('2026-12-08', '2026-12-10')).toBe(2);
    expect(noitesCobradas('2026-12-08', '2026-12-09')).toBe(1);
    expect(noitesCobradas('2026-12-08', '2026-12-08')).toBe(1);
  });
});