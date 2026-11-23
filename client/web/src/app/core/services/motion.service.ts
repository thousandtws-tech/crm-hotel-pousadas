import { Injectable, inject, PLATFORM_ID, DestroyRef, OnDestroy } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Router, Scroll } from '@angular/router';
import { Subscription, filter } from 'rxjs';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

export interface ScrollRevealOptions {
  y?: number;
  duration?: number;
  delay?: number;
  stagger?: number;
  trigger?: HTMLElement;
  start?: string;
  ease?: string;
}

export interface ParallaxOptions {
  yPercent?: number;
  scrub?: boolean | number;
  start?: string;
  end?: string;
}

@Injectable({
  providedIn: 'root'
})
export class MotionService implements OnDestroy {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly router = inject(Router);
  private isRegistered = false;
  private lenis: Lenis | null = null;
  private lenisTick: ((time: number) => void) | null = null;
  private routerScrollSub: Subscription | null = null;
  private lenisPausado = false;

  constructor() {
    if (this.isBrowser) {
      this.ensurePluginRegistered();
      // Resiliência: elementos entram em opacity:0 até o ScrollTrigger disparar.
      // Aba em 2º plano, restore do bfcache ou retorno de suspensão podem impedir
      // a avaliação — refresh recalcula e dispara os triggers já passados.
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && !this.lenisPausado) ScrollTrigger.refresh();
      });
      window.addEventListener('pageshow', (e) => {
        if (e.persisted && !this.lenisPausado) ScrollTrigger.refresh();
      });
      // Conteúdo assíncrono (acomodações, CMS, imagens) muda a altura da
      // página depois da hidratação — sem refresh os triggers das seções
      // de baixo disparam na posição antiga e a seção aparece "atrasada".
      if (typeof ResizeObserver === 'function') {
        let t: ReturnType<typeof setTimeout> | null = null;
        const ro = new ResizeObserver(() => {
          if (this.lenisPausado) return;
          if (t) clearTimeout(t);
          t = setTimeout(() => {
            if (!this.lenisPausado) ScrollTrigger.refresh();
          }, 350);
        });
        ro.observe(document.body);
      }
    }
  }

  public ngOnDestroy(): void {
    if (this.lenisTick) gsap.ticker.remove(this.lenisTick);
    this.lenisTick = null;
    this.routerScrollSub?.unsubscribe();
    this.routerScrollSub = null;
    this.lenis?.destroy();
    this.lenis = null;
  }

  /**
   * Smooth scroll (Lenis) com ponte para o ScrollTrigger: o raf do Lenis
   * roda no ticker do gsap e cada frame informa o ScrollTrigger. Idempotente;
   * desligado em prefers-reduced-motion.
   */
  public iniciarLenis(): void {
    if (!this.isBrowser || this.prefersReducedMotion || this.lenis) return;
    this.ensurePluginRegistered();
    this.lenis = new Lenis({
      duration: 1.15,
      easing: (t: number) => Math.min(1, 1.001 - 2 ** (-10 * t)),
      smoothWheel: true,
    });
    this.lenis.on('scroll', ScrollTrigger.update);
    this.lenisTick = (time: number) => this.lenis?.raf(time * 1000);
    gsap.ticker.add(this.lenisTick);
    gsap.ticker.lagSmoothing(0);

    // O scroll nativo do router (scrollPositionRestoration:'top') não mexe o
    // animatedScroll do Lenis — sem esta ponte a navegação "grudava" no fundo
    // da página anterior. Reexecuta a restauração via Lenis: posição salva
    // (voltar), âncora (#seção) ou topo (navegação nova).
    this.routerScrollSub ??= this.router.events
      .pipe(filter((e): e is Scroll => e instanceof Scroll))
      .subscribe((e) => {
        if (e.position) {
          this.lenis?.scrollTo(e.position[1], { immediate: true });
        } else if (e.anchor) {
          this.lenis?.scrollTo(`#${e.anchor}`, { immediate: true });
        } else {
          this.lenis?.scrollTo(0, { immediate: true });
        }
      });
  }

  /** Congela o smooth scroll enquanto um modal/bottom-sheet está aberto —
   *  evita disputa de wheel/raf e preserva a posição de elementos sticky. */
  public pausarLenis(): void {
    this.lenisPausado = true;
    this.lenis?.stop();
  }

  public retomarLenis(): void {
    this.lenisPausado = false;
    this.lenis?.start();
  }

  public get isBrowser(): boolean {
    return isPlatformBrowser(this.platformId);
  }

  public get prefersReducedMotion(): boolean {
    if (!this.isBrowser || typeof window.matchMedia !== 'function') return true;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  public get isMobile(): boolean {
    if (!this.isBrowser) return false;
    return window.innerWidth < 768;
  }

  private ensurePluginRegistered(): void {
    if (!this.isRegistered && this.isBrowser && typeof window.matchMedia === 'function') {
      gsap.registerPlugin(ScrollTrigger);
      this.isRegistered = true;
    }
  }

  /**
   * Creates an isolated, leak-proof GSAP Context bound to a component scope.
   * If destroyRef is provided, automatically calls ctx.revert() on component destruction.
   */
  public createScope(
    scopeElement: HTMLElement,
    setupFn: (context: gsap.Context) => void,
    destroyRef?: DestroyRef
  ): gsap.Context | null {
    if (!this.isBrowser) return null;

    this.ensurePluginRegistered();

    const ctx = gsap.context((self) => {
      if (this.prefersReducedMotion) {
        // If reduced motion is requested, reveal all content immediately
        gsap.set(scopeElement.querySelectorAll('*'), { clearProps: 'all' });
        return;
      }
      setupFn(self);
    }, scopeElement);

    if (destroyRef) {
      destroyRef.onDestroy(() => {
        ctx.revert();
      });
    }

    return ctx;
  }

  /**
   * Hero entrance sequence: background subtle scale + staggered content reveal
   */
  public animateHero(
    scope: HTMLElement,
    elements: {
      background?: HTMLElement | null;
      eyebrow?: HTMLElement | null;
      title?: HTMLElement | null;
      subtitle?: HTMLElement | null;
      ctas?: HTMLElement | null;
      scrollIndicator?: HTMLElement | null;
    }
  ): gsap.core.Timeline | null {
    if (!this.isBrowser || this.prefersReducedMotion) return null;

    const tl = gsap.timeline({ defaults: { ease: 'power2.out' } });

    // 1. Background image enters with gentle fade and micro-scale
    if (elements.background) {
      tl.fromTo(
        elements.background,
        { scale: 1.035, opacity: 0.8 },
        { scale: 1.0, opacity: 1, duration: 1.4, ease: 'power2.out' },
        0
      );

      // Subtle scroll parallax on desktop
      if (!this.isMobile) {
        gsap.to(elements.background, {
          yPercent: 10,
          ease: 'none',
          scrollTrigger: {
            trigger: scope,
            start: 'top top',
            end: 'bottom top',
            scrub: 0.5
          }
        });
      }
    }

    // 2. Editorial content sequential entrance with tight, elegant stagger
    const contentItems: HTMLElement[] = [];
    if (elements.eyebrow) contentItems.push(elements.eyebrow);
    if (elements.title) contentItems.push(elements.title);
    if (elements.subtitle) contentItems.push(elements.subtitle);
    if (elements.ctas) contentItems.push(elements.ctas);

    if (contentItems.length > 0) {
      tl.fromTo(
        contentItems,
        { opacity: 0, y: 30 },
        {
          opacity: 1,
          y: 0,
          duration: 0.85,
          stagger: 0.1,
          ease: 'power3.out'
        },
        0.15
      );
    }

    // 3. Scroll indicator arrives last
    if (elements.scrollIndicator) {
      tl.fromTo(
        elements.scrollIndicator,
        { opacity: 0 },
        { opacity: 1, duration: 0.8, ease: 'power2.out' },
        0.75
      );
    }

    return tl;
  }

  /**
   * Editorial scroll reveal for sections and blocks
   */
  public animateScrollReveal(
    target: HTMLElement | HTMLElement[] | string,
    options: ScrollRevealOptions = {}
  ): gsap.core.Tween | null {
    if (!this.isBrowser || this.prefersReducedMotion) return null;

    const {
      y = 32,
      duration = 0.85,
      delay = 0,
      stagger = 0.08,
      trigger,
      start = 'top 90%',
      ease = 'power2.out'
    } = options;

    return gsap.fromTo(
      target,
      { opacity: 0, y },
      {
        opacity: 1,
        y: 0,
        duration,
        delay,
        stagger,
        ease,
        scrollTrigger: {
          trigger: trigger || (target as any),
          start,
          once: true
        }
      }
    );
  }

  /**
   * Parallax for large editorial images
   */
  public animateParallax(
    image: HTMLElement,
    container: HTMLElement,
    options: ParallaxOptions = {}
  ): gsap.core.Tween | null {
    if (!this.isBrowser || this.prefersReducedMotion || this.isMobile) return null;

    const {
      yPercent = 8,
      scrub = 0.6,
      start = 'top bottom',
      end = 'bottom top'
    } = options;

    return gsap.fromTo(
      image,
      { yPercent: -yPercent },
      {
        yPercent: yPercent,
        ease: 'none',
        scrollTrigger: {
          trigger: container,
          start,
          end,
          scrub
        }
      }
    );
  }

  /**
   * Subtle editorial image reveal (curtain / clip-path style)
   */
  public animateImageReveal(
    image: HTMLElement,
    container: HTMLElement,
    options: { duration?: number; delay?: number } = {}
  ): gsap.core.Tween | null {
    if (!this.isBrowser || this.prefersReducedMotion) return null;

    const { duration = 1.1, delay = 0.1 } = options;

    return gsap.fromTo(
      image,
      {
        clipPath: 'inset(12% 0% 0% 0%)',
        scale: 1.04,
        opacity: 0.85
      },
      {
        clipPath: 'inset(0% 0% 0% 0%)',
        scale: 1.0,
        opacity: 1,
        duration,
        delay,
        ease: 'power3.out',
        scrollTrigger: {
          trigger: container,
          start: 'top 88%',
          once: true
        }
      }
    );
  }
}
