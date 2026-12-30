# Pompki
Licznik pompek na telefon (PWA, czysty HTML/CSS/JS). Bliźniak aplikacji badmintona: GitHub Pages + ten sam projekt Supabase.

- `js/core.js` logika (testy: `node test/core.test.js`), `js/app.js` ekrany telefonu, `js/desk.js` i `css/desk.css` osobny widok na komputer (mysz i okno od 900 px, skala `--z` od 1700 px), `js/cloud.js` chmura, `sw.js` praca bez sieci i powiadomienia
- `supabase/pompki.sql` tabele i reguły dostępu, `supabase/functions/pompki-push` wysyłka powiadomień
- Po zmianie plików podbić `V` w `sw.js` i `?v=` w `index.html`

## Chmura
Włączona 30.12.2026: tabele z `supabase/pompki.sql` i funkcja `pompki-push` (weryfikacja JWT wyłączona celowo, funkcja sama sprawdza logowanie) są wdrożone, klucze VAPID wspólne z badmintonem.
Do kliknięcia w panelu Supabase: Authentication, URL Configuration, Redirect URLs: `https://krzysi3kjurczak-beep.github.io/Push-upsApp/`.

## Uwaga
Adres github.io jest wspólny z badmintonem: logowanie też jest wspólne, a aktualizacja badmintona czyści pamięć podręczną Pompek (odtwarzają ją same przy starcie z internetem). Danych to nie dotyczy.

Przypomnienia: `supabase/reminders.sql` (harmonogram `pompki-tick` co 5 minut, wdrożony 30.12.2026). Tekst w dwóch kopiach: `Core.remind` i funkcja `pompki-push`.

Centrum powiadomień, wyzwanie 30 dni z nagrodą i przełom roku: `supabase/notes.sql` (wdrożone 30.12.2026). Każde powiadomienie to wiersz w `pompki_notes`; wyzwalacz w bazie budzi `pompki-push`.

Zakładki przełącza `nav()` przez `history.replaceState`: nie dokładać wpisów historii (`location.hash =`), bo Chrome pokazuje wtedy biały pas przy prawej krawędzi.

Stęknięcia przy pompkach (`rep0`–`rep4` w `js/sound-data.js`): „Effort Sounds (Male) – Audio Pack”, VoiceBosch (SoundBiter), https://opengameart.org/content/effort-sounds-male-audio-pack, licencja [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Przycięte, wyrównana głośność, zapisane jako MP3; te pliki są na tej samej licencji.

Pobieranie: jedna funkcja `pompki_pull` (`supabase/pull.sql`) oddaje tylko zmiany od ostatniego razu. Zapis serii nic nie pobiera (`Cloud.push`), licznik na żywo nie łączy się z bazą aż do „Zapisz”, a zapasowe pytanie idzie co 5 minut przy otwartej aplikacji. Cel roku: `Core.yearGoal` i jego kopia `pompki_year_goal`.

Archiwum powiadomień: `supabase/archive.sql`, znacznik `arch` w `pompki_notes`.

Cel roku ma się dać osiągnąć: `supabase/yeargoal.sql` i `Core.yearGoal` (dwie kopie, zmieniać razem). W grudniu nie rośnie, a po zrobieniu podnosi go tylko ćwiczący (`up_y`, `up_g`). Pod koniec miesiąca (2 dni) i roku (5 dni) osiągnięcia pokazują następny poziom tylko wtedy, gdy jest realny.

Dźwięk powiadomienia do pobrania: `sounds/pompki-powiadomienie.mp3` (akord C G D E). Instrumenty: VSCO 2 Community Edition (CC0).

Dźwięki miotełki, zgniatanego papieru i koperty w centrum powiadomień są z badmintona (źródła: `docs/DZWIEKI-LICENCJE.md` w repozytorium badminton-stats).

„Co nowego”: lista `NEWS` w `js/app.js`. Przy każdym wydaniu z czymś widocznym dopisz wpis z jego numerem.

Cele tygodnia, miesiąca i roku: cel dnia × dni robocze (`Core.planDays`, `weekGoal`, `monthGoal`, `yearGoal`; w bazie `pompki_plan` i `pompki_year_goal`, zmieniać razem). Panel kibica, kolejne wyzwania, słowa zachęty i przypomnienia: `supabase/panel.sql`. Długość wyzwania i start zapisuje tylko baza (`pompki_set_challenge`, `pompki_ch_restart`), nigdy zapis profilu.

Stan wyzwania (9:00 i 21:00 dla obojga) i kopie przypomnień dla kibica: `supabase/watch.sql`. „Napisz” kibica: okienko `writeSheet`, w powiadomieniu systemowym pole tekstowe (`sw.js`, akcja `napisz`); tekst idzie w części adresu po `#`, więc nie trafia na serwer strony.

Usuwanie i zmiany na dwa dotknięcia: `twice(klucz, przycisk, pytanie, funkcja)` w `js/app.js`. Dymki mieszkają w otwartym oknie (`dock`), inaczej nie dałoby się ich dotknąć. Trwałe usuwanie powiadomień: `supabase/purge.sql`.
