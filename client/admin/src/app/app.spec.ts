import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';

describe('App', () => {
  it('renderiza o shell com navegação, avisos e recuperação de versão', async () => {
    await TestBed.configureTestingModule({ imports: [App], providers: [provideRouter([])] }).compileComponents();
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('router-outlet')).toBeTruthy();
    expect(el.querySelector('app-toasts')).toBeTruthy();
    expect(el.querySelector('app-confirm')).toBeTruthy();
    expect(el.querySelector('app-release-update')).toBeTruthy();
  });
});
