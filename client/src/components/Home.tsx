import { useState } from 'react';
import { storage } from '../socket';
import { CardView } from './CardView';

interface Props {
  initialCode: string;
  busy: boolean;
  onCreate: (name: string) => void;
  onJoin: (code: string, name: string) => void;
}

export function Home({ initialCode, busy, onCreate, onJoin }: Props) {
  const [name, setName] = useState(storage.name);
  const [code, setCode] = useState(initialCode);
  const trimmed = name.trim();
  const codeOk = /^[A-Za-z0-9]{5}$/.test(code.trim());

  return (
    <div className="home">
      <div className="logo-cards" aria-hidden>
        <CardView card={{ suit: 'H', rank: 13 }} className="logo-card l1" />
        <CardView card={{ suit: 'S', rank: 14 }} className="logo-card l2" />
        <CardView card={{ suit: 'D', rank: 12 }} className="logo-card l3" />
      </div>
      <h1 className="title">
        İhaleli <span>Batak</span>
      </h1>
      <p className="sub">Üye olmadan, linkle 4 kişilik online batak</p>

      <label className="field">
        <span>Adınız</span>
        <input
          value={name}
          maxLength={16}
          autoComplete="nickname"
          placeholder="ör. Kerem"
          onChange={(e) => setName(e.target.value)}
        />
      </label>

      {initialCode ? (
        <button className="btn primary big" disabled={!trimmed || busy} onClick={() => onJoin(initialCode, trimmed)}>
          {busy ? 'Bağlanılıyor…' : `${initialCode} odasına gir`}
        </button>
      ) : (
        <>
          <button className="btn primary big" disabled={!trimmed || busy} onClick={() => onCreate(trimmed)}>
            Yeni oda kur
          </button>
          <div className="divider">veya</div>
          <form
            className="join-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (trimmed && codeOk) onJoin(code.trim().toUpperCase(), trimmed);
            }}
          >
            <input
              value={code}
              maxLength={5}
              placeholder="Oda kodu"
              autoCapitalize="characters"
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
            <button className="btn" type="submit" disabled={!trimmed || !codeOk || busy}>
              Katıl
            </button>
          </form>
        </>
      )}

      <details className="rules">
        <summary>Kurallar</summary>
        <ul>
          <li>Tek deste, herkese 13 kart. Herkes kendi için oynar.</li>
          <li>İhale 5'ten başlar, herkes bir kez konuşur. En yüksek veren kozu seçer ve ilk eli açar.</li>
          <li>Herkes pas geçerse ilk konuşan 4'e alır.</li>
          <li>Renge uymak zorunludur; o renk yoksa koz atmak zorunludur.</li>
          <li>Mümkünse yerdeki kartı büyütmek zorunludur.</li>
          <li>Koz kırılmadan kozla el açılamaz (elde başka renk varsa).</li>
          <li>İhaleyi tutturan aldığı el kadar, batan ihalesi kadar eksi yazar.</li>
          <li>Diğerleri aldığı el kadar yazar; hiç el alamayan ihale kadar eksi yazar.</li>
          <li>11 el sonunda en yüksek puan kazanır.</li>
        </ul>
        <p className="rules-sub">Arcade modu</p>
        <ul>
          <li>
            Her elin başında bir el kartı çekilir: Çifte Puan, Kozsuz El, Son El Bonusu, Tam İsabet, Ağır Ceza, Altın
            Kart (o kartın düştüğü eli alan +2), Bomba (o kartın düştüğü eli alan −3) veya Hızlı El.
          </li>
          <li>Herkes 1 güçle başlar (en fazla 2). İhaleyi tutturan ya da üst üste 3 el alan yeni güç kazanır.</li>
          <li>
            Kalkan: eksi puanı siler. Çarpan: aldığın her el 2 puan sayılır (ihaleyi tutturma eşiği değişmez). İkisi de
            ilk karttan önce açılır.
          </li>
          <li>Dürbün: rakibin bir kartını görürsün. Takas: bir kartını rakibin rastgele bir kartıyla değişirsin.</li>
          <li>Her hamle için 15 saniye var; süre dolarsa senin yerine bot oynar.</li>
          <li>
            Altın: her el +2, ihaleyi tutturana +3, her kesişe +1, biriktirdiğin her 4 altına +1 faiz (en fazla +2).
            Geride kalana ek altın.
          </li>
          <li>
            El aralarında market açılır: maç boyu sende kalan tılsımlar (en fazla 4) ve güç alırsın. Herkes “Hazırım”
            deyince sonraki el dağıtılır.
          </li>
          <li>Son el Final Eli: bütün puanlar ×2.</li>
          <li>
            Kural büken tılsımlar da var: Hafif Adım (büyütmek zorunda değilsin), Erken Koz, Uzun Kol (elde bir kez renge
            uymama), Pazarlıkçı (4’ten ihale), Altıncı His. Tılsımların üstüne gelince ya da dokununca ne yaptıkları yazar.
          </li>
          <li>Hırsız rakibin gücünü çalar, Asa bir kartını rengin en büyüğü yapar, İkinci Şans 1 farkla batmaktan kurtarır.</li>
          <li>Hızlı El kartında hamle süresi 7 saniye. İşin varsa “🤖 Oto” ile koltuğunu bota bırakıp izleyebilirsin.</li>
          <li>
            4. ve 8. el Patron elidir: Sessiz Masa (güç yok), Ağır Koz (ilk 3 el kozsuz) veya Kör Masa (ihalede 6 kartın
            kapalı). Patron elinde ihaleyi tutturan +3 altın alır; elden sonra herkes bedava bir Mühür seçer.
          </li>
          <li>Markette Burç kartları da çıkar: kesiş, ihale tutturma veya küçük kartla alma için kalıcı seviye.</li>
          <li>Lobide başlangıç çantanı seç: Esnaf, Kâhin, Savaşçı veya Kumarbaz.</li>
          <li>Tılsımlardan gelen puan el başına en fazla 4’tür.</li>
        </ul>
        <p className="rules-sub">Kombo modu (yeni)</p>
        <ul>
          <li>Batak değil, ayrı bir oyun: herkese 5 kart. Sıran gelince desteden ya da yerdeki karttan çek, bir kart at.</li>
          <li>
            Elindeki 5 kart poker eli gibi puanlanır: Çift, İki Çift, Üçlü, Kent, Floş, Full, Kare, Floş Kent. Puan = çip ×
            çarpan; komboyu oluşturan kartlar kendi değerini çip olarak ekler.
          </li>
          <li>
            Elinde en az Üçlü varsa (2. hamlenden itibaren) atarken <b>Kapat</b> diyebilirsin. Diğerlerine son birer hamle
            kalır, sonra herkes elini açar ve herkes kendi puanını alır.
          </li>
          <li>
            Kapatan en iyi ele sahipse ×2 alır. Değilse <b>alttan geçilir</b>: kapatan 0 alır, en iyi elin sahibi ×1,5 alır.
          </li>
          <li>Kimse kapatmazsa herkes 6 hamle yapınca eller bonussuz açılır. Maç 12 el sürer.</li>
          <li>
            El sonlarında dükkân açılır: tılsımlar (en fazla 4, nadirden 1) ve el tipi seviyeleri (+10 çip, +1 çarpan). Altın:
            her el +3, kapatıp kazanan +2, en iyi el +2, sonuncu +2, her 5 altına 1 faiz.
          </li>
        </ul>
      </details>
    </div>
  );
}
