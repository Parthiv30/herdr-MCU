import { div, image } from "gpui-kit";
import { checking, closeOverlay, props, settings, window as appWindow } from "herdr";

export class EntranceView {
  init(_props, cx) {
    this.width = 0;
    this.height = 0;
    this.openedAt = Date.now();
    this.startedAt = null;
    this.ended = false;
    if (!checking()) this.timer = cx.timer.every(33, (cx) => this.tick(cx));
  }

  tick(cx) {
    if (this.ended) return;
    const window = appWindow();
    const paintTimedOut = this.startedAt === null && Date.now() - this.openedAt >= 1000;
    if (window?.visible === false || window?.active === false || paintTimedOut || this.elapsed() >= this.duration) {
      this.finish();
      return;
    }
    if (this.startedAt !== null) cx.notify();
  }

  elapsed() {
    return this.startedAt === null ? 0 : (Date.now() - this.startedAt) / 1000;
  }

  close() {
    this.ended = true;
    this.timer?.cancel();
  }

  finish() {
    if (this.ended) return;
    this.close();
    const id = props()?.overlay;
    if (id) closeOverlay(id);
  }

  render() {
    const root = div().id(this.role).relative().size_full().overflow_hidden()
      .on_size_change((size, cx) => {
        const zoom = Number(settings()?.zoom) || 1;
        this.width = size.width / zoom;
        this.height = size.height / zoom;
        if (this.width && this.height) this.startedAt ??= Date.now();
        cx.notify();
      })
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.finish(); });
    if (this.width && this.height) return root.children(this.scene(this.elapsed()));
    return root.children(this.assets.map((src) => image(src).absolute().left(0).top(0).size(1).opacity(0)));
  }
}
