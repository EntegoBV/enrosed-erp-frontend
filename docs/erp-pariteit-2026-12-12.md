# ERP-pariteit · 12 december 2026

De eerste ontwerpversie op TEST was `4efda75a`, gebaseerd op de productietree van `origin/main` op `478cf1e5`. De tweede versie bouwt daarop voort. De bestaande routes blijven behouden. De hoofdrouter en aanmeldlogica zijn uitgebreid voor de drie aparte apps. De eerste tabel is een inventaris van workflows en resterende controles per module. Onderaan staan de feitelijk uitgevoerde controles per ronde.

| Onderdeel en ingang | In de bron | Nog te verifiëren |
| --- | --- | --- |
| Toegang · `/`, `/login`, `/voorwaarden`, `/offerte/:token`, onbekend pad | Start verwijst naar Dashboard. Aanmelden, voorwaarden en de offerte via token zijn publieke ingangen. ERP en Mail hebben `authGuard`. Zonder sessie gaat een ERP-deeplink naar login met `returnTo`. Partneraccounts gaan vanuit de ERP-guard naar het partnerportaal. | Open een beschermde deeplink uitgelogd, meld daarna aan en controleer bestemming en query. Controleer geldige, verlopen en ongeldige offertelinks, sessieverloop en een onbekend pad. Test autorisatie per actie ook via de API. |
| Partnerportaal · `/partner`, `/partner/{melden,meldingen,inkooporders,voorraad}` | Eigen lazy shell en `partnerGuard`. Personeel gaat vanuit de partnerroute terug naar Dashboard. `/partner/containers` verwijst naar inkooporders. | Controleer de portaalnavigatie als partner en toegang tot eigen meldingen, containers en voorraad. Probeer een object van een andere partner en een rechtstreeks ERP-pad. |
| Dashboard en analyses · `/dashboard`, `/dashboard/{agenda,open}`, `/analyses/:section` | Bestaande agenda en werkvoorraad. `/analyses` opent `cash`. Secties zijn `cash`, `overview`, `sales`, `inventory`, `purchasing`, `result`, `market` en `website`. | Controleer doorklik naar klant, verkoop, inkoop en financiën, tellers en terugnavigatie. Open agenda en werkvoorraad ook rechtstreeks. |
| Verkoopregister · `/sales`, `/sales/:id`, `/sales/:id/edit`, `/revisions`, `/palletberekening` | Offertes, facturen, partners en archief, inclusief container- en deelsplitsingen. Adres ondersteunt `tab`, oude `scope=PARTNER`, `payment=open`, `docs=f\|cn`, `q` en `nieuw=1\|tekst`. Register voegt sortering, groepsweergave, compacte rijen, één bewaarde filterset en voorvertoning toe. | Controleer een URL met factuurfilter, een partnercontainer en een gesplitste order. Vergelijk rijtellingen en totalen bij zoeken, wissen, sorteren, groeperen en herladen. Verifieer archiveren, herstellen en verwijderbevestiging voor toegestane documentstatussen. |
| Offerte tot factuur · `/sales?nieuw=1&tab=OFFERTE`, `/sales?nieuw=tekst`, `/sales/:id/edit`, `/offerte/:token` | Nieuw document, zoekbare klantkeuze, klant aanmaken en productkiezer. Sales-editor houdt versiecontrole, opslaan, verzending en offerte-naar-factuur als eigen acties. Expliciete verzendactie blijft gescheiden van autosave. | Doorloop offerte met bestaande én nieuwe klant. Controleer btw-land, ontbrekende verplichte velden, productaantallen, vracht, concept na herladen, openstaande wijzigingen, PDF en opvolging. Verifieer klantacceptatie en factuur/creditnota met testrecords. Oefen verzending alleen via een testontvanger. |
| Inkoop · `/purchasing`, `/purchasing?nieuw=1&leverancier=:id`, `/purchasing/:id[/edit]`, `/purchasing/tracking`, `/douane` | Werkvoorraad en archief, leverancier, status en zoekterm, met dezelfde registerbediening als Verkoop. Detail behoudt lading, betaling, nacalculatie en ontvangst. Detail ondersteunt `?section=payments`. | Controleer keuze van leverancier en containertype, wisselkoersen, import- en prijsgegevens, ontvangst en voorraadboeken. Open een gekoppelde betaling rechtstreeks. Controleer track-and-trace en geblokkeerde verwijdering van ontvangen orders. |
| Voorraad en jaarinventaris · `/stock`, `/stock/inventaris`, `/stock/inventaris/telling/:id`, `/stock/inventaris/afsluiting/:id` | Voorraadadres leest `q`, `locatie`, `categorie` en `onderweg=1`. Nieuw filter Uitverkocht gebruikt de geselecteerde locatie of het totaal, zowel dozen als losse stuks. Onderweg staat apart van aanwezige voorraad. | Vergelijk totaal en locatie, dozen en losse stuks, nul/negatief, onderweg, demo en productfamilies. Controleer afdruk/export vanuit de bestaande inventarisworkflow, telling en afsluiting op testdata. |
| Catalogus · `/products`, `/products/new`, `/products/:id`, `/products/:id/{edit,translations}`, `/categories`, `/catalog-export`, `/catalog/texts` | Catalogus leest bestaande lijstquery, heeft zoek-, status- en sorteerbediening en koppelt naar product, editor, vertalingen en PDF-uitvoer. De letterlijke route `/products/new` staat vóór `:id`. | Controleer zoeken op SKU, familie, variant of naam, lijststatus na teruggaan, productduplicatie, foto’s en vertalingen. Vergelijk PDF met gekozen taal, prijzen en selectie. |
| Relaties en aanvragen · `/customers`, `/suppliers`, `/prospects[/:id]`, `/klantlogins`, `/contactaanvragen`, `/contacten` | Klantlijst leest `q` en `status` bij openen. `?klant=:id` opent de kaart en `?nieuw=1` opent de invoer. Leveranciers en prospects hebben hun bestaande beheeracties. | Heropen een klant vanuit een melding en de plusknop vanuit een reeds geopende lijst. Controleer zoekresultaten, adres- en btw-validatie, leveranciersgegevens, dubbele invoer en opvolging van aanvragen. |
| Kosten & bank · `/costs`, `/facturen`, `/kosten`, `/bank` | `view` kiest bank, open, incoming, invoices, costs of analysis. `/facturen` verwijst naar `/costs?view=invoices`. Odoo, bankmatching, inkomende facturen en CSV-acties blijven bereikbaar via de module. | Test bankregels, toewijzingen en aflettering, factuurpreview, containerkosten, betaalstatus en CSV met een afgebakende periode. Controleer Odoo/KBC en Peppol met testtoegang en expliciete bevestiging vóór een externe handeling. |
| TICA en veiling · `/tica`, `/veilingverkopen`, `/veilingverkopen/melding[/:id]` | TICA-tabbladen en import van creditnota-PDF staan in de bron. Veiling heeft aparte routes voor nieuwe en bestaande meldingen met vertrekguard. | Controleer herkenning van huidige en historische SKU’s, verkoopeenheid en voorraadkoppeling met een testimport. Hertoets dubbele import en bewerken/annuleren van een veilingmelding. |
| Mail/CRM · `/mail?chat=:key`, `/mail/:id`, `/mail/{relaties,opvolgen,offertes,instellingen}` | Eigen shell. Numerieke oude gesprekslinks worden op dezelfde lijst afgehandeld. Relatiekaarten gebruiken `/mail/relaties/:soort/:id` voor klant, leverancier, prospect of contact. Aliassen `/inbox[/:id]` en `/mail/pijplijn` blijven. | Controleer inbox, wisselen van gesprekken, bijlagen, antwoordconcepten en herstel na herladen. Verifieer focus en terugnavigatie op telefoon. Gebruik testontvangers als verzending deel is van de controle. |
| Website · `/website`, `/website/{layout,texts,products,categories,seo,publication}` | Bestaande beheerpagina’s en redirects voor de oude `/website-builder`-adressen. Layout, teksten, categorieën en SEO gebruiken een vertrekguard. | Open bestaande bookmarks, bewerk en annuleer een concept, controleer vertalingen, SEO en de scheiding tussen opslaan en publiceren. Controleer publicatie in de testomgeving. |
| Documenten en beheer · `/files`, `/settings`, `/settings/{overzicht,deleted-items}`, `/activity`, `/countries`, `/barcodes`, `/stock-locations`, `/more` | Bestanden ondersteunt voorvertoning en verder laden. Instellingen beheert onder meer tarieven, locaties, weergave en push. Documentaliassen verwijzen naar `/files`. Logboek heeft Verder laden. | Controleer upload, zoeken, sorteren, meer laden, bestand openen/downloaden en terugkeren uit voorvertoning. Test herstel van verwijderde items, foutmeldingen bij ongeldige tarieven en push op een geregistreerd testtoestel. |

De Nederlandse aliassen `/verkoop[/:id]`, `/inkoop[/:id]`, `/producten[/:id]`, `/voorraad`, `/klanten`, `/leveranciers`, `/instellingen`, `/analyse` en `/home` staan in de router. `/documenten`, `/media` en `/settings/documents-media` komen uit bij Bestanden.

## Controles over schermen heen

- **Zoeken, sorteren en laden.** Verkoop en Inkoop filteren geladen rijen met signalen. Mail en CRM-relaties laden bij het einde van de lijst extra records. Bestanden en Logboek hebben een knop of observatie voor verder laden. Controleer lege resultaten, fout en retry, geen dubbele rijen na extra laden en behoud van selectie bij Terug.
- **Concepten en validatie.** De vertrekguard vraagt de eigen `canDeactivate()` van het scherm. Controleer Opslaan, weggaan zonder opslaan en blijven, plus herladen tijdens opslaan en conflicten met een nieuwere versie. Vergelijk desktopbediening met de iOS-invoer en native terugknop.
- **Toetsenbord en toegankelijkheid.** `⌘/Ctrl+K` opent het commandovenster, `/` zoekt op de pagina en `?` opent sneltoetsen. Controleer zichtbare focus, tabvolgorde, pijlen in keuzebalken en registers, `Shift+F10` voor rijacties, spatie voor voorvertoning en `Esc` voor sluiten en focusterugkeer. Controleer toegankelijke namen, statusmeldingen, schermlezer, 200% zoom, touch en een Duo met open scharnier.

## Visuele controle met lokale demogegevens

De Angular-webapp draaide lokaal met de Quarkus-demo. Alleen de oude dashboardbediening is in de bestaande Chrome-sessie bekeken. Er zijn geen productiegegevens in de beelden opgenomen. De vormgeving is geïnspireerd op `Enrosed ERP prototype.zip`. De tien HTML-, CSS- en JS-bestanden van het uitgepakte voorbeeld kwamen byte voor byte overeen met de aangeleverde zip.

| Venster in CSS-pixels | Bekeken |
| --- | --- |
| 390 × 844 en 430 × 932 | Producten, scrollen tot één tab, actiemenu, nieuwe offerte, klantkeuze en offertescherm |
| 466 × 678 | Gesloten Duo met een zijbalk voor producten, bank en bestanden |
| 669 × 951 en 951 × 669 | Open Duo in beide richtingen met productlijst en foto’s, detailkeuze, relaties, orders en dashboard |
| 768 × 900 en 1024 × 768 | Klantlijst met gegevenspaneel en het inkoopregister |
| 1440 × 900 en 1920 × 1080 | Werkdag, planning, zoeken, verkoop, productkeuze, voorraad, facturen, analyses, bestanden, Mail zonder gekoppelde mailbox, instellingen en lege login-aanvragen |
| 2560 × 1440 en 3440 × 1440 | Bank in donkere weergave en fotocatalogus met productdetail |

### Dichtheid van het productregister

Bij 1440 × 720 en dezelfde tien demoproducten verdeeld over vier categorieën toont `main` acht volledige rijen. De nieuwe compacte tabel toont alle tien, inclusief de kolommen voor prijs, voorraad, marge en publicatie. Een gewone rij ging van 52,75 naar 36 px en de miniatuur van 36 naar 28 px. De filterbalk ging van 48 naar 40 px. Bij 1440 × 900 passen in beide versies alle tien producten. De fotocatalogus in het prototype toont op 1440 × 720 acht tegels in twee rijen met eigen voorbeelddata. Die rechtstreekse fotokeuze blijft optioneel in de nieuwe versie. Langere namen, varianten en extra meldingen mogen rijen laten groeien. Op aanraakschermen is extra ruimte behouden.

Dit zijn browserweergaven op gesimuleerde schermformaten. De fysieke vouw, systeemstrook, camera, native terugnavigatie en het schermtoetsenbord vereisen een toestel. De Angular-build controleert of de frontend compileert. Er is geen testcode geschreven of uitgevoerd. Volledige functionele pariteit, rolwissels en externe integraties blijven onbevestigd.

## Tweede ronde · interacties en appstarts

De visuele referentie was `Enrosed ERP prototype.zip`. De gedragsreferentie was het ingelogde ERP in Chrome, alleen ter inzage. De onderstaande bediening gebeurde lokaal met fictieve gegevens in een geïsoleerde omgeving. Alleen de echte TEST-release wordt apart gecontroleerd in Chrome.

| Ingang | Gecontroleerd in de interface | Grens van de controle |
| --- | --- | --- |
| Producten op desktop | Oude logo, 36 px standaardrij, alle tien producten op 1440 × 720, product kiezen, pijltjestoets naar de volgende rij, detailpaneel, contextmenu, Escape en kolommen | Geen massabewerking, export of extern publiceren |
| Producten op Duo | Gesloten zijbalk, open portret met doorlopende kop, filters onder de horizontale vouw op 669 × 951, extra navigatie in landschap | Vensters met gesimuleerde aanraakbediening. Geen fysieke toetsing van de schermranden |
| Verkoop en Prijsopbouw | Fictieve offerte bewerkt, een product gekozen en opgeslagen, opnieuw geopend en prijsopbouw uitgeklapt op 466 × 678. Per stuk € 3,14 en voor 24 stuks € 75,36. De losse K is uit het label, de klantprijs en waarschuwing blijven beschikbaar | Geen echte klantprijs of verzending. Geen wijziging aan berekeningen |
| Inkoop in landschap | Overzicht links, tweede dossier gekozen, Lading en zoekterm behouden bij 951 → 669 → 466 → 951. Bewerken kwam op het juiste producttabblad. Terug herstelde dossier, Lading en zoekterm | De editor heeft samenvatting links en handelingen rechts. Geen betaling, ontvangst of boeking uitgevoerd |
| Meer | Zoekterm met vijf resultaten op meerdere breedtes, wissen, opnieuw zoeken, resultaat openen en terug naar dezelfde zoekterm. Ook pijltje en Enter op smal scherm | Alleen voorbeeldregisters. Rechten en persoonlijke schermen via de bestaande navigatieregels |
| Vraag je ERP | Toetsenbordselectie van open offertewaarde en tik op voorraadwaarde vulden het veld zonder verzenden. Escape sluit. Controle van positie op desktop en drie Duo-formaten | Beschikbaarheid gesimuleerd. Vragen zijn beperkt tot de ondersteunde analysegegevens. Geen verzoek naar AI gestuurd |
| Mail | Desktop met vaste balk, mobiele plus en keuze van afzender. Concept en afzender na sluiten en draaien. Dossierkoppeling in de adresregel. Nieuwe mail en antwoord met een tweede fictieve identiteit | Uitgaande verzoeken lokaal onderschept. Gekozen adres in beide verzoeken, mailbox bij nieuwe mail en bestaande conversatie bij antwoord. Geen echte mail verzonden |
| Berichtvertaling | Desktopmenu en lang indrukken op telefoon, originele tekst bij Nederlandse vertaling, laadstatus, fout bij onbeschikbaarheid, terug naar origineel | De bestaande vertaalroute krijgt het bericht-ID. Synthetische respons, geen extern model bevraagd |
| Afzonderlijke webapps | Mail, Documenten en Media toegevoegd via Safari in een tijdelijke iPhone Duo-simulator op iOS 27.3. Elk pictogram opende de juiste zelfstandige aanmelding. WebKit apart uitgelogd gestart en na lokale demoaanmelding terug naar de juiste module, inclusief ERP | Geen fysiek toestel. De volledige aanmelding binnen elk geïnstalleerd venster en een upgrade van oude pictogrammen zijn niet aangetoond |

### Installatie en bestaande snelkoppelingen

Het ERP-manifest stond eerst al in de HTML en aanmelding kon een module buiten haar eigen bereik brengen. Nu volgt de installatie-informatie het pad vóór het starten van Angular en bij interne navigatie. Elke module heeft een aanmeldpad binnen haar eigen bereik. De bestaande ERP-app houdt haar start op `/dashboard`. De bestandenbibliotheek op `/files` blijft de gezamenlijke ingang.

| App | Start | Aanmelding |
| --- | --- | --- |
| ERP | `/dashboard` | `/login` |
| Mail | `/mail` | `/mail/login` |
| Documenten | `/files/documents?view=all&kind=DOCUMENT` | `/files/documents/login` |
| Media | `/files/media?view=all&kind=IMAGE` | `/files/media/login` |

Open in Safari **Meer → App op dit toestel → Zet op beginscherm**. Kies de app en gebruik het deelmenu van Safari. De bestemming van eerder geïnstalleerde pictogrammen moet op het toestel worden gecontroleerd.

De rest van de eerste matrix blijft van toepassing. Er is geen volledige regressiecontrole per rol of integratie uitgevoerd, geen testcode toegevoegd en geen testsuite gedraaid.

## Duo en beginscherm · na ac63fd01

De schermvergelijkingen gebruiken demogegevens. De afmetingen hieronder zijn CSS-pixels uit een browser met een gesimuleerde schermgrootte. De wijzigingen aan de schermen zitten in `7db4c1da` en `621fb439`. De laatste correctie op de hoogte van de chatrijen staat in dezelfde wijziging als deze notitie.

| Workflow | Gecontroleerd | Resterende grens |
| --- | --- | --- |
| Dashboard en Verkoop, 669 × 951 | Eén balk. Te doen schuift 46 px omhoog. Filter Alleen acties geeft 8 van 16 offertes en na wissen weer 16. Websiteofferte geopend, gedraaid, dichtgevouwen en teruggegaan. De balk houdt ruimte vrij en neemt geen breedte over uit een lopende animatie. | Werkelijke positie van klok, batterij en aanraakbare rand op de Duo. |
| Inkoop, bewerken en dossier | Ordergegevens staat boven de nacalculatie. De tab Producten, het aantal en de focus bleven behouden bij draaien en vouwen. In landschap staan dagboek en ontvangst links en documenten rechts. Ontvangstbevestiging geopend en geannuleerd. | Geen ontvangst of voorraadmutatie uitgevoerd. De scheiding volgt de schermsegmenten of de bestaande Duo-vouwpositie. |
| Inkooporder exporteren | Smal zijpaneel met acties onder de tekst. Laatste optie en Sluiten bereikbaar. Inspectiedossier en interne calculatie met lokale demogegevens als PDF geopend of gedownload. | Geen verzending naar een leverancier. |
| Mail, eerste weergave en hervatten | Een verouderde zichtbare hoogte van 863 op 951 px gesimuleerd. Direct en via Dashboard → Meer → Mail vult Mail vanaf de eerste gemeten weergave de beschikbare 951 px. Concept bleef bij draaien en verkleinen voor het toetsenbord behouden. | De afwijking in hoogte is nagebootst. Het moment waarop iOS de hoogte op het toestel doorgeeft is onbekend. |
| Mail, eerste snelle scroll | WebKit 27.2 stelde de maat van zeven variabele chats uit. De lijst groeide van 1642 naar 1692 px bij de eerste scroll. Na vooraf opmaken van de mobiele rijen blijft de lijst 1692 px. Laatste chat eindigt op 879 px en tabs beginnen op 887 px. | Browser met aanraakschermemulatie, zonder fysieke onderrand. Controle op zeer lange mailboxen blijft open. |
| ERP, Mail, Documenten en Media | Vier afzonderlijke startlinks en aanmeldpaden. Ingelogd in Chrome op TEST naar Dashboard na Mail. Lokale demo-aanmelding keerde terug naar elke gekozen module. Safari op de iOS-simulator bereikte de vier inlogpagina’s via directe links. | Installatie naast elkaar, koude start via een bestaand of nieuw pictogram en de fysieke Duo zijn afzonderlijke controles. |

## Gesloten Duo, desktop en opstarten · na 25f87018

De Duo-wijzigingen staan in `125773a8`, de desktopwijzigingen in `641bff3d`. Beelden en interacties zijn gecontroleerd met demogegevens. Deze controles vullen de matrix aan en vervangen geen controle per rol.

| Onderdeel | Gecontroleerd | Begrenzing |
| --- | --- | --- |
| Gesloten Duo | Achtergrond van Dashboard en de meescrollende offerte, verticale stappen met vorige en volgende, terugknop in de inkooprail en ontvangst bij Volgende stap. Licht en donker, ook met krappe breedte of hoogte. | Gereserveerde systeemruimte nagebootst. Klok en statusbalk vragen een fysieke Duo. Ontvangstbevestiging geannuleerd. |
| Weergave | Standaard Duo, met afzonderlijke iPhone-keuze voor ERP, Mail, Documenten en Media. Voorkeuren bleven bewaard na herladen. Invoer in offerte en container en zoeken in Producten bleven staan tijdens omschakelen en vouwen. | De keuze is lokaal per werkruimte binnen de browseropslag. Een geïsoleerde installatie heeft eigen opslag. Geen synchronisatie tussen toestellen. |
| Producten | Gesloten van zes naar zeven volledige rijen, filter en varianten uitgeklapt. Desktop bij 1280 px met 36 px per rij, inclusief Onderweg, Marge en publicatiekanalen. | Synthetische producten, ook met zes kleurvarianten. |
| Werkdag op desktop | 1280, 1440 en 1680 px. Dashboard, vraag invullen met toetsenbord, offerte en tab Levering, inkoopregels met lange bedragen, Mail en bestandsbeheer met zoekveld en zijpaneel. | Geen vraag verstuurd, geen echte bestelling of berichten gewijzigd. |
| Mail en appstarts | Alle vier startadressen en hun inlogroutes met eigen manifest. Mail, Relaties, Opvolgen, Offertes en Instellingen via hun eigen URL. | Browsercontrole is geen koude start vanaf een fysiek beginschermpictogram. |

### Opstarten ten opzichte van 641bff3d

De enige vooraf geladen Mail-code in de hoofdrouter is de routebeschrijving. Na dezelfde rechtencontrole kunnen de Mail-omgeving en de gevraagde pagina tegelijk laden. Het vooruitladen van overige ERP-tabbladen wacht op de eerste geslaagde navigatie. De cache van privégegevens, serviceworkers, app-identiteiten en aanmeldlogica zijn niet aangepast.

Bij gelijke gesimuleerde 45 ms wachttijd per statisch bestand verscheen de chatlijst in Chrome na 314 in plaats van 423 ms en in mobiele WebKit na 344 in plaats van 450 ms. Mediaan van drie koude starts per variant met lokale demoantwoorden. Op desktop startten voor de bruikbare weergave van Documenten 51 in plaats van 114 scripts. Voor de overige schermen was er in deze simulatie geen duidelijke tijdwinst. De acht paren schermafbeeldingen van de vier startschermen in beide browsers waren byte voor byte gelijk.

## Gesloten Duo na 9c3f7474

De vergelijkingen gebruiken dezelfde demo-offerte en mobiele vensters. De versie met de rechterstrook is gemeten bij 466 × 678 met een rechterinzet van 84 px. In de smallere browserweergave is ook 382 × 580 zonder extra inzet gebruikt.

| Onderdeel | Wat is nagegaan |
| --- | --- |
| Verkoop → offerte | Van de lijst naar de offerte, via Bewerken naar Producten, terug naar de offerte en via Acties → Terug naar de lijst. Rechts bij 466 × 678 staat Acties 8 px boven de hoofdnav. De bestaande PDF-instellingen en annuleringsbevestiging geopend en weer gesloten. Focus ging naar het venster en keerde terug naar Acties. Geen annulering of verzending. |
| Beheren | Op de gesloten Duo volgt de navigatie de doorlopende offerte. Bij Producten begon het productblok in de vorige versie op 374 px met de splitsingskaart erboven. Nu begint het op 52 px, 8 px onder de kop. Terug naar Gegevens toont ook de inleiding. Scrollen naar Levering en Controle, de pijlen, snelle wissels, een kort venster, de laatste stap en terugvouwen met focus in aantal zijn gecontroleerd. De lijst tussen de pijlen scrolde 51 px zonder dat de pagina meebewoog. |
| Meer en standaard iPhone | Het glas van de ingeklapte titel loopt over de beschikbare zijruimte. Standaard iPhone reserveert geen eigen zijstrook. ERP, Mail, Documenten en Media houden de ondernavigatie en werkelijke veilige insets. De vier voorkeuren staan in de bestaande lokale opslag. |
| Open en desktop | De beelden van Meer, offerte en Beheren bij 669 × 951, 951 × 669 en 1280 × 800 zijn per scherm vergeleken met 9c3f7474. Alle negen paren waren byte voor byte gelijk. |
| Systeemgrens | Een meetpagina met viewport-fit=cover in Safari op de gesloten Duo-simulator met iOS 27.3 meldde een scherm van 466 × 678, een webvlak van 382 × 580 en 0 px insets. Safari hield rechts 84 px buiten het webvlak. De zelfstandige weergaven zijn browsersimulaties. De exacte ruimte vanuit een geïnstalleerd pictogram en de klok op fysieke hardware zijn niet geverifieerd. |

### Gesloten Duo · Hybride in 35909f39 (eerste versie, bediening inmiddels vervangen)

De derde keuze onder Instellingen → Dit toestel → Weergave → Gesloten Duo volgt de actieve werkruimte, ook binnen een andere installatie. De opslag is lokaal per WebKit-container. Duo-indeling blijft de standaard. Hybride gebruikt de bestaande iPhone-pagina en de beschikbare vensterbreedte. In deze eerste versie waren de acties versleepbaar langs de rechterrand. Dit kon bedragen afdekken. Voor de huidige bediening zie de laatste sectie.

| Onderdeel | Controle met lokale demonstratiegegevens |
| --- | --- |
| Offerte | Via Bewerken naar de volgende stap en terug. PDF opent de bestaande instellingen. Annuleren zit in Meer met de bestaande bevestiging. Niets verzonden. |
| Inkoop en Producten | Detail, menu en bewerken. Inkoop opent het bestaande exportvenster. Opslaan reageert op wijzigingen. Tijdelijke tekst in beide editors bleef staan bij 382 × 580 → 669 × 951 → 951 × 669 → gesloten en bij wisselen van voorkeur. Geen ontvangst of opslag uitgevoerd. |
| Andere apps | De chat gebruikt Terug, zoeken indien beschikbaar en Meer. Lijst, lezer en schrijver behouden hun eigen bediening. Documenten en Media gebruiken Terug en Meer, met de bestaande selectiemodus. Na herladen bleven ERP, Mail en Media op Hybride en Documenten op Standaard iPhone. |
| Bereik | Chrome met gesimuleerde rechterinzet van 84 px op 466 × 678 en een smaller venster. Op offerte, container en product werd de balk 52 px hoog en kwam hij bij omhoog scrollen terug op 184, 184 en 140 px. WebKit op 382 × 580 apart bekeken. Geen fysiek toestel of bewijs van de exacte systeemzone in standalone. |

### Open Duo in landschap · Hoofdnavigatie en Inkoop (basis 35909f39)

| Onderdeel | Controle met demogegevens |
| --- | --- |
| Hoofdnavigatie | Bij 951 × 669 en 84 px rechterinzet begon de balk eerst op 68 px op Dashboard en 140 px op Meer. Nu op beide rond 201 px, met acht tikzones van 45–54 px. Media blijft bereikbaar via Meer → Documenten & media. Bij 465 px hoogte scrolde alleen de balk 121 px en terug. WebKit geeft geen rechthoek van de systeemklok. De marge is bewust ruim en vraagt nog een controle op het toestel. |
| Inkoop | Lijst en dossier beginnen hoger, respectievelijk op 108 en 60 px. Zoeken kreeg focus, Escape hield 001 vast, wissen gaf een leeg veld met focus. Het filtermenu en de samenvatting toonden het bedrag bij Nu te betalen en de teller bij Actie vereist. Archief, Weergave, Track & trace, Openen en Bewerken blijven bereikbaar. |
| Dossier | Route en planning gebruiken de ordergegevens. Lading vroeg bij twee bezoeken aan dezelfde leverancier één keer de foto-index op. Alle negen foto's kwamen tijdens scrollen in beeld. De variant zonder foto kreeg een pictogram. |
| Grenzen | Donker en licht in Chrome, ook 867 × 610 zonder zij-inzet, 382 × 580 en 669 × 951. Inkoop bij 1280 × 800 gaf dezelfde opname als bij 35909f39. Geen fysiek toestel. |

### Open Duo · Container bewerken (d03a0ae4)

| Onderdeel | Controle met demogegevens |
| --- | --- |
| Naast elkaar | Bij 951 × 669 met rechts 84 px inzet staan de order, de vijf secties en de meldingen links. Het formulier rechts scrolde zelfstandig ruim 1.000 px tot Partnercontainer. Bij 867 × 610 zonder inzet staan de acties in de kopregel. Een gemelde schermvouw begrenst de kolommen. |
| Invoer en terug | Pijl omlaag ging van Overzicht naar Producten. Betalingen bleef geselecteerd bij 669 × 951 → 382 × 580 → 951 × 669. De gewijzigde proefnaam verscheen weer op Overzicht. Terug bood Opslaan, Niet opslaan en Annuleren. Na Annuleren bleef de invoer staan. De voorbeeldberekening kwam uit lokale demogegevens. |
| Ontvangen | De eigen actieruimte onder de linker lijst laat de velden rechts vrij. De bestaande bevestiging is geopend en afgebroken. Geen boeking of opslag uitgevoerd. |

### Gesloten Duo · Hybride met acties in de kopregel (basis 36882c1b)

| Onderdeel | Controle met demogegevens |
| --- | --- |
| Inkoop → Overzicht | Op 382 × 580 verdween een deel van het bedrag bij Afspraak onder het zwevende menu. De acties zitten nu in de kopregel van 44 px. Tijdens omlaag scrollen komt PDF onder Meer. Bij omhoog scrollen keert PDF terug. Voorlopig, Afspraak en Verschil bleven vrij bij stilstand in licht en donker. Het geopende menu bedekt ook de ontvangknop, zodat de laatste keuze bereikbaar blijft. |
| Producten | In de proeflijst met Display, Domes en Boxes 13 is de strip 382 px breed. De eerste marge is 16 px. De vervaging is 6 px in plaats van 16 px en verdwijnt op het einde. Met focus op de laatste knop scrolde de rij van 0 naar 148 px en terug. De laatste knop eindigde rond x=370. De pagina zelf werd niet breder. De bestaande plus eindigt op x=376, met 14 px tussen navigatie en plus. |
| Toestelgrenzen | Dezelfde bruikbare breedte in Chrome bij 382 × 580 en 466 × 678 met een nagebootste inzet van 84 px. Safari in de iOS 27.3 Duo-simulator toonde de gesloten startschermen via een lokaal aangeboden TEST-build. Rotaties en kleinere vensters zijn browsersimulaties. Gewone iPhone op 390 px en desktop op 1280 px activeerden Hybride niet. Geen fysieke Duo, geïnstalleerde PWA of echt schermtoetsenbord geverifieerd in deze ronde. |

### Hybride · Dashboard en verkoopdocument (basis fb7ebc72)

| Onderdeel | Controle met demogegevens |
| --- | --- |
| Safari op de gesloten Duo-simulator | Scherm 466 × 678, webvlak en visualViewport 382 × 580, rechterinzet 0. De browser raakte de proefknop op x=381. Verder naar rechts en midden in de systeemstrook gaf elementFromPoint geen doel terug. De app gebruikt daarom de kopregel en schuift alleen de achtergrond door als WebKit een inzet geeft. Geen bewijs voor de fysieke klok of een geïnstalleerde PWA. |
| Dashboard | Eén titel naast Zoeken, Meldingen en Meer. Drie tikvlakken van 44 × 44 px. Plus 52 × 52 px in het bestaande dock. De knoppen eindigen op x=380. Zoeken kreeg invoerfocus, de bel toonde drie proefmeldingen, Meer en Toevoegen openden. Escape bracht de focus terug. |
| Offerte | In de vorige versie bedekte de kop 44 px van de sectierij. Bij 382 × 580 en bij 466 × 678 met nagebootste rechterinzet van 84 px sluiten beide rijen op y=44 aan. Na de eerste drie sectietikken begon de gekozen sectie rond y=115, circa 10 px onder de rij. Status bleef bij het pagina-einde geselecteerd. Onderbalk kromp en kwam terug. Donker en licht, verzonden demo-offerte, PDF-instellingen, Meer en terug zonder verzending of annulering. |

### Mail · open Duo in landschap en desktop (basis 6df73c0a)

| Onderdeel | Controle met lokale proefberichten |
| --- | --- |
| Chats naast gesprek | In Chrome bij 951 × 669 met een gesimuleerde rechterinzet van 84 px ging de chatlijst na selectie van 475,5 naar 303,5 px. Het gesprek kreeg circa 564 px. In WebKit bij 867 × 610 met een navigatiebalk links werd de verhouding 281 / 522 px. Bij twee door de browser gemelde schermsegmenten begrenzen de segmenten de kolommen. Die fysieke variant is niet geverifieerd. |
| Terug naar de chatlijst | De laatste rij stond voor openen op y=577. Na selectie was ze zichtbaar op y=609 en na sluiten kreeg dezelfde rij focus op y=577 bij dezelfde scrollpositie (1.011 px). |
| Bericht lezen | Inkomend en uitgaand, 16 proefberichten. Onderruimte bij gesloten schrijver van 64 naar 10 px plus veilige onderrand. Het laatste bericht eindigde op y=659 bij 669 px hoogte. Lees meer was aantikbaar en vouwde ruim 2.200 tekens open. Bijlageknop en link afzonderlijk naast de plus bereikbaar. |
| Concept | Tekst bleef staan bij wisselen via portret en gesloten terug naar open landschap en na sluiten en opnieuw openen van het schrijfvenster. Geen mail verstuurd. |
| Start en hervatten | WebKit met gesimuleerde standalone-indicatie op /mail koos mail.webmanifest. Bij het eerste zichtbare appvlak en na laden was de onderrand y=610 van 610 px. In Chrome bleef het gesprek bruikbaar na gesimuleerd bevriezen, hervatten en draaien. Geen installatie of hardwareclaim. |
| Desktop | Bij 1280 × 800 van zes naar acht volledige rijen, bij 1440 × 900 van zeven naar tien. Zelfde lijst en filterpositie, twee regels tekstvoorbeeld, vaste schrijver met afzender. Shift+Tab hield de rij in beeld onder de filters van 44 px. |

### Hybride · gesloten Duo met verticale acties (basis 84d77163)

| Onderdeel | Controle met demogegevens |
| --- | --- |
| Inkoop, Producten en Verkoop | Document en editor hebben een eigen verticale zijbalk voor contextacties. Bij 382 px en bij 466 px met 84 px gereserveerd bleef 332 px over voor de inhoud. Acties van 44 × 44 px staan binnen de rand. De hoofdtabs blijven onderaan op schermen met een dock. |
| Inkoop → Producten | Bij een vertrokken demo-order opent de zwevende knop de bestaande vraag ‘Container ontvangen?’. Alleen Annuleren uitgevoerd. Het laatste product bleef na het uitklappen van de hoofdtabs 22 px boven de actie. De productregel en het menu konden open en dicht. Ook bekeken bij 382 × 428 en lichte weergave met 22 px onderinzet. |
| Documenten, Media en Mail | Rechteracties gecontroleerd in de bestandslijsten en in een chat. De selectie- en schrijfmodus behouden hun eigen bediening. |
| Afbakening | Browserprofielen in Chrome met een gesimuleerde schermmaat en veilige insets. Gewone iPhone, Duo-indeling, open Duo en desktop houden de bestaande bediening. Fysieke toetsing van de camera, systeemstrook en gebaren blijft open. |

### Mail · open Duo in landschap (basis 99236447, TEST-build QYIS-HTGO)

| Onderdeel | Controle met uitsluitend demogegevens |
| --- | --- |
| Chats → gesprek → + | Chrome 159 met zelfstandig venster nagebootst op 951 × 669 en 84 px rechterinzet. Het schrijfvenster groeide van 544 naar 847 van de 867 bruikbare pixels. Het eindigt 8 px boven de gemelde toetsenbordgrens. WebKit 27.2 op 867 × 610 met linkernavigatie gaf 783 px. Bij een gemelde fysieke schermscheiding blijft het invoerveld rechts van de vouw en is de breedteschakelaar verborgen. |
| Toetsenbord sluiten | In de browsersimulatie bleef WebKit op de oude versie na sluiten en teruggaan bij een vastgelopen visualViewport op 310 van 610 px staan. Nu gebruiken beide panelen 610 px en de laatste rij eindigt op y=610. Bij vertraagd herstel zonder tweede resize en met focus en oude offset herstelde Chrome van 352 naar 669 px met het concept open. Beide sluitroutes herhaald met donker en licht. |
| Lijstbreedte en concept | Eerste selectie 35/65, daarna 50/50 en terug met tik en toetsenbord. Zoekterm en zoekresultaat behouden. Lijst en gesprek keerden na twee wissels terug op dezelfde scrollposities. Eén editor met dezelfde 72 tekens en gekozen tweede demoafzender na sluiten, draaien, vouwen en terugkeren. Een tekst van 2990 tekens scrolde intern bij 212 px zichtbare hoogte. Lokale voorbeeldbijlage toegevoegd en verwijderd. Geen bericht verstuurd of AI-verzoek uitgevoerd. |
| Afbakening | Desktop 1280 × 800 en 1440 × 900 behouden de vaste balk met afzender. De standen, insets, zelfstandige weergave en toetsenbordgrenzen zijn browserprofielen. Geen fysieke Duo, echte schermvouw, geïnstalleerde PWA of gesplitst iOS-toetsenbord in deze controle. |

### Productdetail · gesloten Duo met hoofdnavigatie rechts (basis 2370ef5d, TEST-build Q47G-HTGO)

| Onderdeel | Controle met demoproduct |
| --- | --- |
| Duo-indeling, rechterinzet | Op 466 × 678 met 84 px rechterinzet en 22 px onderinzet blijft het bovenste deel van de strook vrij volgens de bestaande Duo-reservering. Terug en ⋯ zijn elk 44 × 44 px en staan op y=363–407. De hoofdnavigatie begint op y=418. Bewerken is de eerste actie onder ⋯, gevolgd door de vijf bestaande opties. Op 466 × 580 blijven alle vijf bestemmingen direct bereikbaar in drie rijen. |
| Duo-indeling, webvlak zonder strook | Op 382 × 580 en 382 × 428 staan Terug, Bewerken en ⋯ boven elkaar in de bestaande rechterkolom, 11 px vrij boven de hoofdnavigatie. Bij scrollen blijven bedragen leesbaar. |
| Interactie | Producten → demoproduct → ⋯, Enter en Escape met focusherstel. Bewerken opende het formulier en Terug de productlijst. Geen boeking of wijziging uitgevoerd. Hybride houdt drie rechteracties en de onderste hoofdnavigatie. Standaard iPhone, gewone iPhone, open Duo in beide standen en desktop gebruiken hun bestaande bediening. |
| Afbakening | Chrome 159 en WebKit 27.2 met gesimuleerde schermen en lichte en donkere weergave. WebKit op 382 px, rechterinzet en korte hoogtes in Chrome. Geen fysieke toetsing van klok, camera, werkelijke aanraakzone of geïnstalleerde PWA. |

### Starttijd · tweede meting op basis van 9414cacb

Het gebouwde hoofdscript importeert twaalf vaste modules. De gegenereerde pagina bevatte tien laadverwijzingen. De twee overige modules (samen 3566 bytes) worden nu parallel met het hoofdscript aangevraagd. De gebouwde bestanden buiten index.html blijven byte voor byte gelijk. Geen wijziging aan routes, rechten, verzoeken om gegevens of caching.

| Profiel | Eerste inhoud | Bruikbaar koud | Opnieuw openen | Hervatten* | Scripts bij eerste gebruik |
| --- | --- | --- | --- | --- | --- |
| Chrome · Dashboard | 228 → 180 | 448 → 394 | 403 → 349 | 28 → 11 | 66 → 66 |
| Chrome · Mail | 384 → 340 | 373 → 329 | 346 → 294 | 27 → 21 | 47 → 47 |
| WebKit · Dashboard | 236 → 217 | 507 → 488 | 432 → 409 | 12 → 12 | 66 → 66 |
| WebKit · Mail | 423 → 384 | 405 → 367 | 337 → 307 | 17 → 9 | 48 → 48 |

Medianen in ms van drie afwisselende runs per versie met 45 ms gesimuleerde wachttijd per statisch bestand. Chrome 159 op 1440 × 940 en WebKit 27.2 op 669 × 951 met gesimuleerde zelfstandige modus. Eerste inhoud is de browsermeting FCP. Bruikbaar is het eerste animatieframe met een zichtbare taak of chatrij. Opnieuw openen gebeurt in dezelfde browsercontext. Verzoekonderschepping voor de vaste demoantwoorden beperkt de warme cache. *Hervatten is gesimuleerd met pageshow, visibilitychange en twee frames. Daaraan is geen snelheidsclaim verbonden. In elk profiel waren de voor- en nabeelden identiek.

### Beginschermiconen · ERP en Mail

- ERP gebruikt de originele roos en letters van public/logo.png op bordeaux. Mail houdt een lichte envelop op bordeaux. De bronontwerpen staan in tools/pwa-icons. De partnerapplicatie behoudt het oude pictogram. De logo’s in de interface blijven ongewijzigd.
- Beide reeksen bevatten volledig dekkende RGB-PNG’s van 180, 192, 512 en 512 px met een veilige uitsnede. De uiterste lichte voorgrond ligt bij de maskeerbare varianten binnen 38,3% (ERP) en 35,3% (Mail) van de beeldbreedte vanaf het midden.
- WebKit met een gesimuleerde zelfstandige start koos het verwachte manifest en touch-icoon voor Dashboard, Mail, Documenten en Media. De vier id’s, scopes en startadressen zijn identiek aan de basisversie. Het vervangen van een bestaand pictogram door iOS is hiermee niet aangetoond.

### Gesloten Duo · Hybride · rechterstrook en ontvangst

- Basis 5e829bb9. Voorheen sloeg Hybride de strookmeting van Duo over. De hoofdinhoud hield de veilige rechterinzet vrij en reserveerde daarnaast tot 50 px. Hybride toetst nu dezelfde eenzijdige rechterinzet, de zichtbare viewport en het DOM-tikpunt onder de gereserveerde bovenzone. De hoofdtabs blijven onderaan.
- In Chrome op 466 × 678 met een gesimuleerde rechterinzet van 84 px ligt de as van de gewone Duo-balk op x 424. De acties bij Inkoop, Producten, Verkoop en Mail verschoven van x 357 naar x 424. Dashboard + kwam van x 354, Mail + van x 353. Bij 466 zonder inzet en 382 zonder inzet bleven de 44 px brede ERP-acties binnen het webvlak. In WebKit op 382 × 580 staat de Mail-knop in dezelfde 46 px brede baan als de chatfuncties.
- Inkoop toont de beschikbare volgende stap in het overzicht en in Meer. Ontvangst in de editor staat eveneens in het overzicht zolang de order ongewijzigd is. Producten heeft geen zwevende ontvangstknop meer. Bij de demo-order waren de laatste productregel, de knop in het overzicht en het bestaande bevestigingsvenster bereikbaar. Beide bevestigingen zijn geannuleerd.
- Mail met een synthetisch gesprek, beide kleurmodi. De brede chatballonnen gingen van 252 naar 322 px bij de hierboven gemeten inzet. Lees meer, einde van de tekst, menu, zoeken met lokaal zoekantwoord, sluiten, schrijven en terug naar Chats zijn bekeken. Het voorbeeldbericht is niet verzonden.
- Deze afmetingen komen uit browserprofielen. Een DOM-tikpunt kan geen iOS-gebaar of afscherming buiten het webvlak uitsluiten. Controle van het werkelijk geïnstalleerde icoon en de fysieke klok en camera blijft nodig.

### Mail · Schrijven op open Duo in landschap

Van, Aan en Cc staan in één kop. De knop voor de ontvangers hergebruikt de bestaande details met Aan, Cc, eventuele Bcc, afzender en onderwerp. De details en de knop Klaar blijven binnen de beschikbare breedte. Bij de kortste hoogte en met een nieuw onderwerp blijft de bijlagenteller bereikbaar. De desktopbalk en de mobiele weergave zonder geopend toetsenbord behouden hun bestaande hoogteregels.

| Zichtbare hoogte | Tekstvak voor (8abe4486) | Tekstvak na |
| --- | --- | --- |
| 200 px | 52 px | 120 px |
| 250 px | 57 px | 170 px |
| 300 px | 89 px | 220 px |
| 350 px | 110 px | 270 px |

- Een kort antwoord met twee Aan- en twee Cc-adressen. Chrome op 951 × 669 met 84 px rechterinzet. De nieuwe hoogtes zijn ook gemeten in WebKit op 867 × 610 zonder rechterinzet. De ruimte boven het venster was 10 px, onder 8 px. Het veld scrolde intern tot regel 34. De afmetingen zijn simulaties van visualViewport met en zonder verschuiving, geen fysiek gesplitst toetsenbord.
- Op beide engines een andere toegelaten demo-afzender gekozen, een Aan en een Cc toegevoegd en het venster gesloten en heropend. Eén tekstvak met hetzelfde concept. Na draaien en vouwen in Chrome bleef de selectie behouden. De 50/50-knop wisselde in WebKit tussen 281 en 402 px en in Chrome tussen 303 en 434 px. De panelen namen na toetsenbordsluiting opnieuw de volledige hoogte in. Op desktop 1280 en 1440 bleef de vaste schrijfbalk zichtbaar.
- Aanraakbediening in WebKit hersteld voor de brede editor en de wisselknop. Met het blokkeren van pointerdown kon een tik eindigen zonder klik. De brede editor houdt de focus nu via mousedown. Geen mail verzonden, AI-verzoek uitgevoerd of echte bijlage geüpload.
