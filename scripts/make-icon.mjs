// Original Quiet mode E. The 16px drawing has a slightly heavier stroke.
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const asset = name => fileURLToPath(new URL("../extension/" + name, import.meta.url));
for (const [size, pad] of [[16, 0], [32, 0], [48, 1], [128, 14]]) {
  const image = sharp(asset(size === 16 ? "toolbar.svg" : "icon.svg"))
    .resize(size - pad * 2);
  if (pad) image.extend({
    top: pad, right: pad, bottom: pad, left: pad, background: "#00000000",
  });
  await image.png().toFile(asset("icon" + size + ".png"));
}
