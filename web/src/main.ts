import "@fontsource/atkinson-hyperlegible/400.css";
import "@fontsource/atkinson-hyperlegible/700.css";
import "@fontsource/grandstander/800.css";
import "@fontsource/mystery-quest/400.css";
import "@fontsource/fredoka/400.css";
import "@fontsource/fredoka/500.css";
import "./styles.css";
import { app } from "./app";
import { sfx } from "./game/sfx";
import { initVoice } from "./game/voice";
import { titleScreen } from "./ui/title";

async function boot(): Promise<void> {
  initVoice(() => undefined);
  app.loadModel();
  app.stage.onPoke = (who) => (who === "cat" ? sfx.word(4) : sfx.soft());
  try {
    await app.stage.load();
  } catch {
    document.body.classList.add("no-webgl");
  }
  document.body.classList.add("booted");
  app.show(titleScreen);
}

void boot();
