# Pompki
Licznik pompek na telefon (PWA, czysty HTML/CSS/JS, bez budowania). Bliźniak aplikacji badmintona: GitHub Pages i ten sam projekt Supabase.

## Pliki
- `js/core.js` logika bez ekranu i sieci, testy: `node test/core.test.js`
- `js/app.js` ekrany telefonu, `js/desk.js` i `css/desk.css` widok na komputer (mysz i okno od 900 px, skala `--z` od 1700 px)
- `js/cloud.js` chmura, `js/vendor/` biblioteka Supabase w stałej wersji (podbija się ją świadomie, razem z nazwą w `cloud.js` i `sw.js`)
- `sw.js` praca bez sieci i powiadomienia
- `supabase/schema.sql` cały stan bazy w jednym pliku, `supabase/functions/pompki-push` wysyłka powiadomień
- Po zmianie plików podbić `V` w `sw.js` i `?v=` w `index.html`. Przy czymś widocznym dopisać wpis w `NEWS` w `js/app.js`

## Baza
- Logowanie w Supabase wymaga adresu `https://krzysi3kjurczak-beep.github.io/Push-upsApp/` w Authentication, URL Configuration, Redirect URLs. Klucze VAPID są wspólne z badmintonem. `pompki-push` ma celowo wyłączoną weryfikację JWT: woła ją baza, a wysłać może tylko to, co baza ma w kolejce.
- Limit jest wspólny z badmintonem, więc telefon pobiera tylko zmiany od ostatniego razu (`pompki_pull`). Zapis nic nie pobiera (`Cloud.push`), szybkie dopisania i znaczniki wiadomości idą jednym wywołaniem (`Cloud.lazy`), aplikacja w tle nie pobiera, a zapasowe pytanie idzie co 5 minut albo co 15, gdy działa połączenie na żywo. Licznik na żywo nie łączy się z bazą aż do „Zapisz”.
- Każde powiadomienie to wiersz w `pompki_notes`; wyzwalacz budzi `pompki-push` raz na operację. Usunięcie kasuje treść, archiwum to znacznik `arch`.
- Harmonogram `pompki-tick` co 10 minut: przypomnienia o pompkach, stan wyzwania (9:00, 21:00, godzina kibica), przełom roku.
- Dwie kopie tej samej logiki, zmieniać razem: `Core.challenge` i `pompki_ch`, `Core.planDays` i `pompki_plan`, `Core.yearGoal` i `pompki_year_goal`, `Core.remind` i `remind` w `pompki-push`, `RTX` w `app.js` i `pompki_reaction_note`.

## Zasady
- Wyzwanie: długość, dni tygodnia (`ch_dow`, bit 0 = poniedziałek) i start zapisuje tylko baza (`pompki_plan_challenge`, `pompki_ch_restart`), nigdy zapis profilu. Ćwiczący dostaje wiadomość o każdej zmianie, bez treści nagrody. Zmiana, która wstecz przerwałaby trwające wyzwanie, jest odrzucana.
- Cele: cel dnia × dni robocze. Cel miesiąca nie rośnie w trakcie, cel roku startuje od 5000 i co miesiąc może urosnąć o 2500, jeśli tempo na to starcza (nigdy w grudniu), a po zrobieniu podnosi go tylko ćwiczący (`up_y`, `up_g`). Pod koniec miesiąca (2 dni) i roku (5 dni) osiągnięcia pokazują następny poziom tylko wtedy, gdy jest realny.
- Zakładki przełącza `nav()` przez `history.replaceState`: nie dokładać wpisów historii (`location.hash =`), bo Chrome pokazuje wtedy biały pas przy prawej krawędzi.
- Usuwanie i zmiany na dwa dotknięcia: `twice()`. Dymki mieszkają w otwartym oknie (`dock`), inaczej nie dałoby się ich dotknąć.
- „Napisz” w powiadomieniu systemowym: tekst idzie w części adresu po `#`, więc nie trafia na serwer strony.
- Adres github.io jest wspólny z badmintonem: logowanie też, a aktualizacja badmintona czyści pamięć podręczną Pompek (odtwarzają ją same przy starcie z internetem). Danych to nie dotyczy.

## Dźwięki
- Stęknięcia przy pompkach (`rep0`–`rep4` w `js/sound-data.js`): „Effort Sounds (Male) – Audio Pack”, VoiceBosch (SoundBiter), https://opengameart.org/content/effort-sounds-male-audio-pack, licencja [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Przycięte, wyrównana głośność, zapisane jako MP3; te pliki są na tej samej licencji.
- Powiadomienie do pobrania: `sounds/pompki-powiadomienie.mp3` (akord C G D E). Instrumenty: VSCO 2 Community Edition (CC0).
- Miotełka, zgniatany papier, koperta i kilka innych są z badmintona (źródła: `docs/DZWIEKI-LICENCJE.md` w repozytorium badminton-stats).

Biblioteka `js/vendor/supabase-*.js`: `@supabase/supabase-js`, licencja MIT.
