/* 形態素解析（kuromoji）でよみがなを付ける。画面を止めないよう別スレッドで動かす */
importScripts("../vendor/kuromoji/kuromoji.js");
const dic = new URL("../vendor/kuromoji/dict/", self.location.href).pathname;
const ready = new Promise((ok, ng) => kuromoji.builder({ dicPath: dic }).build((e, t) => (e ? ng(e) : ok(t))));
self.onmessage = async ({ data }) => {
  try {
    const t = await ready;
    postMessage({ id: data.id, out: data.texts.map(s => t.tokenize(s).map(x => [x.surface_form, x.reading || "", x.pos, x.pos_detail_1])) });
  } catch (e) { postMessage({ id: data.id, error: String(e && e.message || e) }); }
};
