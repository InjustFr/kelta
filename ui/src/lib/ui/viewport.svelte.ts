class Viewport {
  width = $state(0);
  height = $state(0);

  constructor() {
    if (typeof window === 'undefined') return;
    const read = (): void => {
      this.width = window.innerWidth;
      this.height = window.innerHeight;
    };
    read();
    window.addEventListener('resize', read);
  }
}

export const viewport = new Viewport();
