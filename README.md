# HZS Treasure Hunt

Mobilna veb igra za treasure hunt na fakultetu, u dizajnu sajta [HZS 2026](https://github.com/strahinjasokolovic1/hzs-2026)
(pixel art, ljubičasta noć, zelena sluz, font VT323, ista paleta i pozadina).

## Kako igra radi

1. **Prijava tima.** Tim bira jednog od **10 likova** na ekranu u stilu Tekken / Mortal Kombat
   (veliki lik na sceni, mreža portreta, kursor `P1`). Ime se ne upisuje: svaki lik ima svoje ime
   (ZOMBI, KASPER, VAMPIR...) i **tim se zove kao lik koji je izabrao**. Lik koji je izabrao jedan tim je zauzet za
   sve ostale (siv, precrtan), uživo na svim telefonima. Baza to garantuje jedinstvenim indeksom.
2. **Pristupni kod.** Posle prijave tim dobija **4-cifreni kod**. Sa njim ostali članovi tima ulaze sa svojih
   telefona („Imam kod tima”) i nastavljaju gde je tim stao. Kod se uvek vidi u zaglavlju igre (dodir na `KOD`).
3. **Start.** Organizator u admin panelu pokreće igru. Svaki tim tada dobija **nasumičan, jedinstven redosled
   checkpointa** (npr. `2 3 5 4 1`) i svoj **prvi hint**. Tim koji se prijavi posle starta odmah dobija svoj
   redosled i prvi hint.
4. **Checkpoint.** Na mestu checkpointa je papir sa QR kodom. Tim ga **slika** u aplikaciji, aplikacija pročita
   QR sa fotografije i server proveri da li je to sledeći checkpoint tog tima. Ako jeste, otključava se hint za
   sledeći checkpoint. Pogrešan redosled, već skeniran ili nepoznat kod daju jasnu poruku.
   Ispod QR koda je i ručni kod od 8 znakova, za slučaj da kamera zakaže.
5. **Mapa.** Jedna mapa (noćno groblje ispred fakulteta, mesec, duše sa sajta) sa startom i 5 checkpointa
   povezanih isprekidanom stazom. Na njoj su likovi **svih timova** i pomeraju se uživo. Tim stoji na polju koje
   odgovara **broju pronađenih checkpointa**, ne na pravom checkpointu: ako tim ima redosled `2 3 5 4 1` i upravo je
   našao checkpoint 3, na mapi stoji na polju **2**. Tako niko ne može da sazna tuđi redosled.
6. **Kraj.** Posle petog checkpointa tim vidi „Blago je vaše!” i svoje mesto. Organizator može da završi igru
   (skeniranje se zaključava).

Ima 5 checkpointa i 5 hintova: hint checkpointa vodi **do** tog checkpointa. Tim sa redosledom `2 3 5 4 1` na
startu dobija hint checkpointa 2, posle skeniranja checkpointa 2 hint checkpointa 3, i tako dalje.

### Admin panel: `#/admin`

- pokretanje, završetak, nastavak igre, nova runda (timovi ostaju) i brisanje svih timova,
- mapa uživo i tabela timova: lik, **kod**, **redosled** (pređeni checkpointi zeleni, sledeći uokviren),
  napredak, broj uređaja, brisanje tima (lik postaje slobodan),
- izmena lokacije i hinta za svaki checkpoint i nova tajna za QR (stari odštampani kod tada ne važi),
- log skeniranja (i pogrešnih),
- **štampa QR kodova** (`#/admin/qr`): jedan A4 list po checkpointu,
- promena admin lozinke.

Početna lozinka je **`hzs-admin-2026`**: promeni je odmah (Admin → Admin lozinka).

## Tehnologije

| Deo | Šta |
| --- | --- |
| Frontend | Vite, React 19, TypeScript, SCSS (isti stek kao hzs-2026), `HashRouter` |
| Baza | Supabase (Postgres + Realtime), sve u `supabase/migrations/` |
| Nasumične rute | edge funkcija `th-routes`: [`js-combinatorics`](https://www.npmjs.com/package/js-combinatorics) pravi svih 120 permutacija checkpointa, [`random-js`](https://www.npmjs.com/package/random-js) bira N različitih uz kriptografski izvor slučajnosti (`crypto.getRandomValues`) |
| QR sa fotografije | browserov `BarcodeDetector` API, a gde ga nema biblioteka [`jsQR`](https://www.npmjs.com/package/jsqr) (fotografija se čita na nekoliko veličina) |
| Štampa QR | [`qrcode`](https://www.npmjs.com/package/qrcode) |
| Likovi i mapa | pixel art iz koda (`src/characters/characters.ts`, `src/map/mapArt.ts`), kao igrica na sajtu HZS 2026 |

Fotografija se snima kroz `<input type="file" accept="image/*" capture="environment">`: na telefonu se otvara
kamera bez posebne dozvole, a radi i na iOS-u i na Androidu (i u Instagram/Facebook browseru).

## Pokretanje lokalno

Potrebni su Node 22+ i Docker.

```bash
npm install
npm run db:start        # lokalni Supabase (Postgres, REST, Realtime, Edge Functions); migracija se primeni sama
npm run functions       # edge funkcija th-routes (u drugom terminalu)
cp .env.example .env.local   # upiši API_URL i PUBLISHABLE_KEY koje je ispisao db:start
npm run dev
```

- Igra: <http://localhost:5173/>
- Admin: <http://localhost:5173/#/admin>
- `npm run db:reset` briše lokalnu bazu i ponovo primenjuje migraciju (čist start).
- Na telefonu u istoj mreži: `npm run dev` sluša na svim adresama (`--host`); `VITE_SUPABASE_URL` tada mora biti IP
  računara, ne `127.0.0.1`. Kamera na telefonu traži HTTPS samo za živi prenos; slikanje kroz `input` radi i na HTTP-u.

`npm run check` pokreće lint, typecheck i production build.

## Povezivanje na pravi Supabase projekat

```bash
npx supabase login
npx supabase link --project-ref <ref-projekta>
npx supabase db push                                         # tabele, funkcije, realtime
npx supabase functions deploy th-routes --no-verify-jwt      # nasumične rute
```

Zatim u Dashboard-u projekta: **Project Settings → Data API → Exposed schemas** dodaj
`public-hzs-treasure-hunt` (bez toga API ne vidi tabele i funkcije igre).

U `.env.local` (ili u build okruženju) postavi `VITE_SUPABASE_URL` i `VITE_SUPABASE_PUBLISHABLE_KEY`
iz Project Settings → API, i `npm run build`. Folder `dist/` se postavlja na bilo koji statički hosting
(`HashRouter`, nema podešavanja ruta).

Napomene:

- Migracija ništa ne pravi u šemi `public`. Javne tabele (`th_game`, `th_teams`) i sve `th_*` funkcije su u šemi
  **`public-hzs-treasure-hunt`** (izložena preko API-ja), a kodovi, rute, hintovi, QR tajne i sesije u šemi
  `th_private` (nije izložena). Zato baza može da deli Supabase projekat sa drugim aplikacijama.
- Ime šeme ima crtice, pa se u SQL-u piše pod navodnicima: `select * from "public-hzs-treasure-hunt".th_teams;`.
  Aplikacija je bira u `src/lib/supabase.ts` (`DB_SCHEMA`), a edge funkcija zaglavljem `Content-Profile`.
- Edge funkcija koristi `SUPABASE_URL` i `SUPABASE_SERVICE_ROLE_KEY` koje Supabase sam postavlja.
- Odmah posle deploya promeni admin lozinku.

## Bezbednost i pravila

- Klijent nikad ne piše direktno u tabele (RLS: javne tabele su samo za čitanje). Sve izmene idu kroz SQL funkcije
  `th_*` (security definer) koje proveravaju token tima ili admin lozinku (bcrypt).
- Svi vide samo lika (ime tima) i broj pronađenih checkpointa. Kod, redosled i hintovi drugih timova se nikad ne šalju.
- Token uređaja se čuva u `localStorage`; u bazi je samo njegov SHA-256 heš.
- Pogađanje 4-cifrenog koda je ograničeno na 25 pogrešnih pokušaja u 10 minuta po IP adresi (timovi na fakultetu
  dele WiFi), a pogrešna skeniranja na 20 u 5 minuta po timu.
- Dva telefona istog tima ne mogu istovremeno da preskoče korak (red tima se zaključava pri skeniranju).
- Isti redosled ne mogu dobiti dva tima: baza ima jedinstven indeks, a funkcija ponavlja izbor ako dođe do sudara.

## Struktura

```text
supabase/
├── config.jsonc                       lokalni Supabase (izlozena sema public-hzs-treasure-hunt; th-routes bez JWT provere)
├── migrations/20261211120000_treasure_hunt.sql   sema, RLS, sve th_* funkcije, pocetni checkpointi
└── functions/th-routes/               edge funkcija: start igre i rute za kasne timove
src/
├── characters/    10 likova (pixel art u kodu) i render u <img>
├── map/           mapa (crta se na platnu 180 x 240) i timovi na njoj
├── screens/       Onboarding (pocetna, ime tima, kod), CharacterSelect, Game, Player
├── admin/         admin panel i stampa QR kodova
├── components/    pikselasta dugmad, paneli, naslovi
└── lib/           Supabase klijent, API, sesija, uzivo stanje, citanje QR-a, zvukovi
```

Likovi se menjaju u `src/characters/characters.ts`: svaki je mreža 16 × 20 slova (`k` ivica, `g` zelena,
`p` ljubičasta... legenda je na vrhu fajla), uz ime (ujedno i ime tima), opis i „statistike” za ekran izbora.
Baza pamti samo broj lika (`character_id`), pa promena imena lika odmah menja i ime tima.
