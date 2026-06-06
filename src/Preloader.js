import gsap from 'gsap';
import { Flip } from 'gsap/Flip';
import { SplitText } from 'gsap/SplitText';

gsap.registerPlugin(Flip, SplitText);

/**
 * Preloader — Orchestrates a multi-step GSAP Flip animation sequence.
 *
 * Flow: stackStart → stackEnter (spread) → stackEnd (collapse) →
 *       fullscreen expand → content reveal → slideshow loop.
 *
 * Accessibility: respects `prefers-reduced-motion` via gsap.matchMedia().
 * Cleanup: all tweens are scoped to a gsap.context() for safe teardown.
 */
export default class Preloader {
	/** @type {gsap.Context} */
	ctx = null;

	/** @type {Element[]} */
	stackItems = [];

	/** @type {number} */
	currentIndex = 0;

	/** @type {number} */
	zIncrement = 50;

	/** @type {gsap.core.Timeline | null} */
	slideshowTl = null;

	/** @type {boolean} */
	reduceMotion = false;

	constructor() {
		this.stackStart = document.querySelector('.stack__start');
		this.stackEnd = document.querySelector('.stack__end');
		this.stackEnter = document.querySelector('.stack__enter');

		// Scope all GSAP work so it can be reverted/killed in one call
		this.ctx = gsap.context(() => this.init());
	}

	// ─── Initialisation ──────────────────────────────────────────────

	async init() {
		// Split text elements in parallel, set initial hidden state
		const [titleSplit, textSplit] = await Promise.all([
			this.createSplit('.content__title', 'words, chars', 'words', {
				stagger: 0.04,
				duration: 1.2,
				ease: 'expo.out',
			}),
			this.createSplit('.content__text', 'lines', 'lines', {
				stagger: 0.1,
				duration: 1.2,
				ease: 'expo.out',
			}),
		]);

		this.titleSplit = titleSplit;
		this.textSplit = textSplit;

		// Use autoAlpha (visibility: hidden + opacity: 0) for elements that
		// should be non-interactive until revealed — avoids invisible click targets
		gsap.set('.preloader__overlay', { autoAlpha: 0 });
		gsap.set('.frame__corner', { autoAlpha: 0, scale: 0 });
		gsap.set('.content__line', { scaleX: 0 });
		gsap.set('.content__location', { autoAlpha: 0, x: -10 });
		gsap.set('.content__counter', { autoAlpha: 0, y: 10 });
		gsap.set('.sidebar__label', { autoAlpha: 0, y: 20 });
		gsap.set(['.badge', '.logo'], { autoAlpha: 0, y: 10 });

		// Respect prefers-reduced-motion: skip the entire preloader sequence
		const mm = gsap.matchMedia();
		mm.add(
			{
				motion: '(prefers-reduced-motion: no-preference)',
				reduceMotion: '(prefers-reduced-motion: reduce)',
			},
			(context) => {
				const { reduceMotion } = context.conditions;
				this.reduceMotion = reduceMotion;

				if (reduceMotion) {
					this.skipToEnd();
				} else {
					this.stepOne();
				}
			},
		);
	}

	// ─── Helpers ─────────────────────────────────────────────────────

	/**
	 * Wraps the SplitText async‑split pattern into a reusable Promise.
	 * Hides the split units and creates a paused reveal tween.
	 *
	 * Returning the tween from onSplit lets SplitText track its progress
	 * across re-splits (e.g. on window resize with autoSplit). If the
	 * reveal already completed (progress = 1), re-split elements are
	 * immediately seeked to their end state — no disappearing text.
	 */
	createSplit(selector, type, mask, animVars = {}) {
		return new Promise((resolve) => {
			new SplitText(selector, {
				type,
				mask,
				autoSplit: true,
				onSplit: (self) => {
					const targets = type === 'lines' ? self.lines : self.chars;
					gsap.set(targets, { yPercent: 105 });

					// Paused tween: played later via the reveal timeline.
					// Returned so SplitText syncs progress on re-split.
					self._revealAnim = gsap.to(targets, {
						yPercent: 0,
						paused: true,
						...animVars,
					});

					resolve(self);
					return self._revealAnim;
				},
			});
		});
	}

	/**
	 * Move items from one container to another, optionally setting zIndex.
	 * Uses a DocumentFragment to batch DOM writes and avoid layout thrashing.
	 */
	moveItems(items, container, zIndexFn) {
		const fragment = document.createDocumentFragment();
		items.forEach((item, i) => {
			if (zIndexFn) gsap.set(item, { zIndex: zIndexFn(i) });
			fragment.appendChild(item);
		});
		container.appendChild(fragment);
	}

	// ─── Animation Steps ─────────────────────────────────────────────

	/**
	 * Step 1 — Fan out from stacked start position into the enter container.
	 */
	stepOne() {
		this.stackItems = gsap.utils.toArray('.image', this.stackStart);
		const state = Flip.getState(this.stackItems);

		this.moveItems(this.stackItems, this.stackEnter, (i) => i);

		Flip.from(state, {
			absolute: true,
			scale: true,
			simple: true,
			duration: 1,
			stagger: 0.05,
			delay: 1,
			ease: 'expo.out',
			onComplete: () => this.stepTwo(),
		});
	}

	/**
	 * Step 2 — Collapse into the end container (vertical strip layout).
	 */
	stepTwo() {
		this.stackItems = gsap.utils.toArray('.image', this.stackEnter);
		const state = Flip.getState(this.stackItems);

		this.moveItems(this.stackItems, this.stackEnd);

		const midIndex = Math.floor(this.stackItems.length / 2);

		Flip.from(state, {
			absolute: true,
			simple: true,
			duration: 1,
			stagger: { each: 0.05, from: 'end' },
			ease: 'expo.inOut',
			onComplete: () => {
				// Elevate only the centre image for the next expansion step
				this.stackItems.forEach((item, i) => {
					gsap.set(item, { zIndex: i === midIndex ? 1 : 0 });
				});
				this.stepThree();
			},
		});
	}

	/**
	 * Step 3 — Expand all images to fullscreen with centre‑out stagger.
	 * Triggers the content reveal in parallel.
	 */
	stepThree() {
		const state = Flip.getState(this.stackItems);

		this.stackEnd.classList.add('is-slideshow');
		this.stackItems.forEach((item) => item.classList.add('is-active'));

		Flip.from(state, {
			duration: 1.6,
			stagger: { each: 0.1, from: 'center' },
			simple: true,
			absolute: true,
			ease: 'expo.inOut',
			onStart: () => this.revealContent(),
		});
	}

	// ─── Content Reveal ──────────────────────────────────────────────

	/**
	 * Reveals the overlay, nav, title, and body text with a sequenced
	 * timeline using position parameters instead of chained delays.
	 */
	revealContent() {
		const tl = gsap.timeline({
			defaults: { ease: 'expo.out' },
			onComplete: () => this.startSlideshow(),
		});

		tl.to('.preloader__overlay', {
			autoAlpha: 0.6,
			duration: 1,
			delay: 0.75,
		})
			.to(['.logo', '.badge'], { autoAlpha: 1, y: 0, duration: 1 }, '-=0.2')
			.to('.frame__corner', { autoAlpha: 1, scale: 1, duration: 0.8, stagger: 0.06 }, '<')
			.add(this.titleSplit._revealAnim.play(), '<')
			.to('.content__line', { scaleX: 1, duration: 1 }, '-=0.9')
			.to('.content__location', { autoAlpha: 1, x: 0, duration: 0.8 }, '-=0.7')
			.add(this.textSplit._revealAnim.play(), '<0.1')
			.to('.content__counter', { autoAlpha: 1, y: 0, duration: 0.8 }, '-=0.6')
			.to('.sidebar__label', { autoAlpha: 1, y: 0, duration: 1, stagger: 0.15 }, '-=0.6');
	}

	// ─── Slideshow ───────────────────────────────────────────────────

	/**
	 * Initialise the slideshow: hide every image except the current one
	 * (centre), then start a recurring GSAP‑driven cycle — avoids
	 * setInterval which cannot be killed alongside GSAP context and
	 * can drift out of sync with the render loop.
	 */
	startSlideshow() {
		this.currentIndex = Math.floor(this.stackItems.length / 2);
		this.zIncrement = 50;

		// Use gsap.utils.wrap for cyclic index arithmetic
		this.wrapIndex = gsap.utils.wrap(0, this.stackItems.length);

		this.stackItems.forEach((item, i) => {
			if (i !== this.currentIndex) {
				gsap.set(item, {
					autoAlpha: 0,
					clipPath: 'inset(0% 0% 100% 0%)',
				});
			}
		});

		this.scheduleNextSlide();
	}

	/**
	 * Uses gsap.delayedCall instead of setInterval — it is tied to the
	 * GSAP ticker, respects context cleanup, and pauses when the
	 * tab is inactive (no wasted CPU).
	 */
	scheduleNextSlide() {
		this.slideshowTl = gsap.delayedCall(1.5, () => this.nextSlide());
	}

	/**
	 * Advance the slideshow by one image.
	 * Animates clipPath (composite‑friendly) and scale (transform).
	 */
	nextSlide() {
		const nextIndex = this.wrapIndex(this.currentIndex + 1);
		const nextItem = this.stackItems[nextIndex];
		const nextImg = nextItem.querySelector('img');

		this.zIncrement++;

		gsap.set(nextItem, {
			zIndex: this.zIncrement,
			autoAlpha: 1,
			clipPath: 'inset(0% 0% 100% 0%)',
		});
		gsap.set(nextImg, { scale: 1.5 });

		gsap.timeline({
			defaults: { duration: 3, ease: 'expo.out' },
			onComplete: () => {
				this.currentIndex = nextIndex;
				this.scheduleNextSlide();
			},
		})
			.to(nextItem, { clipPath: 'inset(0% 0% 0% 0%)' })
			.to(nextImg, { scale: 1 }, '<')
			.add(() => this.updateCounter(nextIndex), 0);
	}

	// ─── Reduced‑motion fallback ─────────────────────────────────────

	/**
	 * When the user prefers reduced motion, skip all animation and
	 * jump straight to the final visible state.
	 */
	skipToEnd() {
		this.stackItems = gsap.utils.toArray('.image', this.stackStart);
		this.moveItems(this.stackItems, this.stackEnd);

		this.stackEnd.classList.add('is-slideshow');
		this.stackItems.forEach((item) => item.classList.add('is-active'));

		gsap.set('.preloader__overlay', { autoAlpha: 0.6 });
		gsap.set('.nav', { autoAlpha: 1, y: 0 });

		// Seek reveal animations to end so text is immediately visible
		this.titleSplit?._revealAnim?.progress(1);
		this.textSplit?._revealAnim?.progress(1);

		// Show micro elements immediately
		gsap.set('.frame__corner', { autoAlpha: 1, scale: 1 });
		gsap.set('.content__line', { scaleX: 1 });
		gsap.set('.content__location', { autoAlpha: 1, x: 0 });
		gsap.set('.content__counter', { autoAlpha: 1, y: 0 });
		gsap.set('.sidebar__label', { autoAlpha: 1, y: 0 });
		gsap.set('.badge', { autoAlpha: 1, y: 0 });
	}

	// ─── Cleanup ─────────────────────────────────────────────────────

	/**
	 * Revert all GSAP animations, SplitText instances, and DOM changes.
	 * Call this when the preloader is no longer needed (e.g. page
	 * transition or SPA unmount).
	 */
	destroy() {
		this.slideshowTl?.kill();
		this.titleSplit?.revert();
		this.textSplit?.revert();
		this.ctx?.revert();
	}

	// ─── Slide counter ──────────────────────────────────────────────

	/**
	 * Update the slide counter with a small digit-flip animation.
	 */
	updateCounter(index) {
		const el = document.querySelector('.content__counter-current');
		if (!el) return;

		const next = String(index + 1).padStart(2, '0');

		gsap.to(el, {
			y: -12,
			autoAlpha: 0,
			duration: 0.3,
			ease: 'power1.in',
			onComplete: () => {
				el.textContent = next;
				gsap.fromTo(el, { y: 12, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.3, ease: 'power1.out' });
			},
		});
	}
}
