// The jump HUD (ticket #136): `2/7 · needs input · SHOP-142`, or "nothing waiting".

export const HUD_MS = 2500;

class HudStore {
  text = $state('');
  #timer: ReturnType<typeof setTimeout> | undefined;

  show(text: string): void {
    this.text = text;
    clearTimeout(this.#timer);
    // one-shot: hide the HUD
    this.#timer = setTimeout(() => this.hide(), HUD_MS);
  }

  hide(): void {
    clearTimeout(this.#timer);
    this.text = '';
  }
}

export const hud = new HudStore();
