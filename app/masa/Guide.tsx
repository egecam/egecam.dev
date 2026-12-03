"use client";

/** The markup, as content/README.md describes it. Tapping an example inserts it. */
const MARKS: { ins: string; code: string; note: React.ReactNode }[] = [
  { ins: "*italik*", code: "*italik*", note: <em>italik</em> },
  {
    ins: "[metin](https://ornek.com)",
    code: "[metin](https://ornek.com)",
    note: <>Bağlantı. Etiketi adresi <code>https://</code> olmadan gösterir, yeni sekmede açılır.</>,
  },
  {
    ins: "[kelime]{kısa açıklama}",
    code: "[kelime]{kısa açıklama}",
    note: "Noktalı altı çizili kelime. Üstüne gelince açıklama görünür, tıklanmaz.",
  },
  {
    ins: "{^kenar notu}",
    code: "{^kenar notu}",
    note: "✻ işareti ve sağ boşlukta not. 1180px altında girintili bloğa döner.",
  },
];

const PLATES: { ins: string; code: string; note: string }[] = [
  { ins: "\n\n:plate[id]\n\n", code: ":plate[id]", note: "Kendi satırında tek başına: tam genişlikte görsel." },
  { ins: ":plate[id] ", code: ":plate[id] Paragraf…", note: "Arkasından metin gelirse paragraf görselin etrafından akar (solda)." },
  { ins: ":plate[id]{right} ", code: ":plate[id]{right} Paragraf…", note: "Aynısı, sağa yaslı." },
];

export default function Guide({ onInsert }: { onInsert: (text: string, atTop?: boolean) => void }) {
  return (
    <div className="guide">
      <p className="note">Bir örneğe dokunursan imlecin olduğu yere eklenir.</p>

      <h3 className="dh3">Frontmatter · dosyanın en üstü</h3>
      <button
        className="gex"
        onClick={() =>
          onInsert(
            "---\ntitle: Başlık\nlang: tr\ntopics: [socio-cultural]\ndate: 2026-12\nplace: Nürnberg\nplaceNote: Written in Nürnberg, Bayern\n---\n\n",
            true,
          )
        }
      >
        <code>{"---\ntitle: Başlık\nlang: tr\ntopics: [socio-cultural]\ndate: 2026-12\nplace: Nürnberg\nplaceNote: Written in Nürnberg, Bayern\n---"}</code>
      </button>
      <dl className="keys">
        <dt>title</dt><dd>Zorunlu. İçinde iki nokta varsa <code>"…"</code> içine al.</dd>
        <dt>lang</dt><dd>Zorunlu. <code>tr</code> ya da <code>en</code>. İlk filtre etiketi olur, heceleme dilini de belirler.</dd>
        <dt>topics</dt><dd>Zorunlu. <code>[political, socio-cultural, data]</code> içinden istediğin sırayla.</dd>
        <dt>date</dt><dd>Zorunlu. <code>YYYY-MM</code> ya da <code>YYYY-MM-DD</code>. “March 2026” diye basılır, kaydı sıralar.</dd>
        <dt>place</dt><dd>İsteğe bağlı. İmzada görünür.</dd>
        <dt>placeNote</dt><dd>İsteğe bağlı. Yerin üstüne gelince etikette yazan.</dd>
      </dl>

      <h3 className="dh3">Metin içi işaretler</h3>
      {MARKS.map((m) => (
        <button key={m.code} className="gex" onClick={() => onInsert(m.ins)}>
          <code>{m.code}</code>
          <span>{m.note}</span>
        </button>
      ))}

      <h3 className="dh3">Görseller</h3>
      {PLATES.map((m) => (
        <button key={m.code} className="gex" onClick={() => onInsert(m.ins)}>
          <code>{m.code}</code>
          <span>{m.note}</span>
        </button>
      ))}
      <p className="note">Yeni bir görsel için Görseller panelini kullan: id'yi verir, görseli seçer, yayınlarken ikisini birlikte gönderir.</p>

      <h3 className="dh3">Kurallar</h3>
      <ul className="note rules">
        <li>Paragrafları boş satır ayırır. Tek satır sonu boşluk sayılır.</li>
        <li>İlk paragraf otomatik versalle başlar, sonrakiler girintili ve aralıksız dizilir.</li>
        <li>Notlar ve açıklamalar <code>*italik*</code> ve bağlantı içerebilir, ama <code>{"}"}</code> içeremez.</li>
        <li>Başlık (<code>#</code>), <code>**kalın**</code>, liste ve alıntı yok: hepsi düz metin olarak basılır.</li>
        <li>Gövdesi boş metin kayıtta listelenir ama bağlantısı olmaz. Duyurmak için böyle bırakabilirsin.</li>
        <li>Dosya adı adrestir: <code>yazi-adi.md</code> → <code>/writings/yazi-adi</code>.</li>
        <li>“This text stays open to revision…” kapanışı sayfanın parçası, metne yazma.</li>
      </ul>
    </div>
  );
}
