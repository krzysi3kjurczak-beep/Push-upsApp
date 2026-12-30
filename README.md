# Pompki
Licznik pompek na telefon (PWA, czysty HTML/CSS/JS). Bliźniak aplikacji badmintona: GitHub Pages + ten sam projekt Supabase.

- `js/core.js` logika (testy: `node test/core.test.js`), `js/app.js` ekrany, `js/cloud.js` chmura, `sw.js` praca bez sieci i powiadomienia
- `supabase/pompki.sql` tabele i reguły dostępu, `supabase/functions/pompki-push` wysyłka powiadomień
- Po zmianie plików podbić `V` w `sw.js` i `?v=` w `index.html`

## Uruchomienie chmury
1. Supabase, SQL Editor: uruchomić `supabase/pompki.sql`.
2. Wdrożyć funkcję `pompki-push` (`supabase functions deploy pompki-push --no-verify-jwt`; funkcja sama sprawdza logowanie). Klucze VAPID są już w sekretach po badmintonie.
3. Authentication, URL Configuration, Redirect URLs: dodać adres `https://krzysi3kjurczak-beep.github.io/pompki/`.
4. W `js/config.js` ustawić `cloud: true`.

## Uwaga
Adres github.io jest wspólny z badmintonem: logowanie też jest wspólne, a aktualizacja badmintona czyści pamięć podręczną Pompek (odtwarzają ją same przy starcie z internetem). Danych to nie dotyczy.
