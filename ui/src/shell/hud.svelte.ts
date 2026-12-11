export const HUD_MS = 2500;

class HudStore {
  text = $state('');
  #timer: ReturnType<typeof setTimeout> | undefined;

  show(text: string): void {
    this.text = text;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.hide(), HUD_MS);
  }

  hide(): void {
    clearTimeout(this.#timer);
    this.text = '';
  }
}

export const hud = new HudStore();
