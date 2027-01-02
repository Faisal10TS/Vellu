// Releasenotes voor het "Wat is er nieuw"-venster (WhatsNewModal.jsx).
//
// Nieuwste release bovenaan. `id` moet uniek en oplopend-op-datum zijn: de app
// onthoudt per gebruiker (localStorage, per apparaat) welke `id` het laatst is
// gezien en toont alles wat daarna kwam — één venster, nieuwste eerst, kruisje
// sluit en markeert alles als gezien. Wie ná een release een account maakte
// (auth created_at) krijgt die release niet: je hoeft niet te lezen wat er
// "gefixt" is aan iets wat je nooit anders hebt gekend.
//
// Per punt: kind = "new" | "improved" | "fix"; audience = wie het ziet
// ("owner", "staff"); text in nl/en/es. Kort houden — één regel per punt, in
// de taal van de gebruiker, zonder jargon. Nieuwe release? Voeg BOVENAAN toe
// met de datum van de deploy.

export const RELEASES = [
  {
    // 02-01-2027: Tammy Taylor Bonaire. Leden krijgen korting op wat ze
    // doorverkopen, maar niet op cabineproducten op dezelfde factuur.
    id: "2027-01-02a",
    date: "2027-01-02",
    title: { nl: "Korting per product", en: "Discount per product", es: "Descuento por producto" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Geef je korting in de Kassa? Dan kies je nu per product of het meedoet. Handig als een klant wel korting krijgt op het ene product en niet op het andere. Op de bon en de factuur staat de korting onder het juiste product.",
          en: "Giving a discount in Sales? You can now choose which products it applies to. Handy when a client gets a discount on one product but not on another. The receipt and invoice show the discount under the right product.",
          es: "¿Haces un descuento en Caja? Ahora eliges a qué productos se aplica. Práctico cuando un cliente tiene descuento en un producto y en otro no. En el recibo y la factura, el descuento aparece debajo del producto correcto.",
        },
      },
    ],
  },
  {
    // 01-01-2027: Tammy Taylor Bonaire. Het team zag in de Kassa niet dat je de
    // betaalwijze kiest en de factuur mailt; en de voorraad moest van 0 af aan.
    id: "2027-01-01a",
    date: "2027-01-01",
    title: { nl: "Duidelijker afrekenen en voorraad", en: "Clearer checkout and stock", es: "Cobro y existencias más claros" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "In de Kassa zie je nu beter hoe de klant betaalt en waar je de factuur naartoe mailt. Vergeten? Dat kan ook nog direct na de verkoop.",
          en: "In Sales it's now clearer how the client pays and where to e-mail the invoice. Forgot? You can still do both right after the sale.",
          es: "En Caja ahora ves mejor cómo paga el cliente y a qué correo enviar la factura. ¿Se te olvidó? También puedes hacerlo justo después de la venta.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Bij Instellingen, Diensten & producten zie je per product wat je voorraad waard is. Met het filter Met voorraad zie je alleen wat je hebt liggen.",
          en: "Under Settings, Services & products you see what your stock is worth per product. The In stock filter shows only what you have.",
          es: "En Ajustes, Servicios y productos ves cuánto valen tus existencias por producto. El filtro Con existencias muestra solo lo que tienes.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Opnieuw beginnen met tellen? Met Alles op 0 zet je in één keer al je aantallen op 0.",
          en: "Starting your count from scratch? Set everything to 0 resets all your amounts in one go.",
          es: "¿Quieres volver a contar desde cero? Con Poner todo a 0 pones todas tus cantidades a 0 de una vez.",
        },
      },
    ],
  },
  {
    // 30-12-2026: op de telefoon had de medewerkers-app geen taalknop.
    id: "2026-12-30c",
    date: "2026-12-30",
    title: { nl: "Kies je taal op je telefoon", en: "Choose your language on your phone", es: "Elige tu idioma en el teléfono" },
    items: [
      {
        kind: "new", audience: ["staff"],
        text: {
          nl: "Bovenaan de app op je telefoon kies je nu zelf je taal, en licht of donker.",
          en: "At the top of the app on your phone you can now choose your own language, and light or dark.",
          es: "Arriba en la app de tu teléfono ahora eliges tu idioma y el modo claro u oscuro.",
        },
      },
    ],
  },
  {
    // 30-12-2026: een salon paste het adres van een teamlid aan en "Wachtwoord
    // vergeten?" gaf niets. Zie loginActie in create-staff-account.
    id: "2026-12-30b",
    date: "2026-12-30",
    title: { nl: "Logins van je team makkelijker regelen", en: "Easier logins for your team", es: "Accesos de tu equipo, más fácil" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Wijzig je bij Instellingen, Team het e-mailadres van een teamlid, dan logt ze voortaan daarmee in. Lukt inloggen niet? Tik bij Bewerk op Nieuwe link mailen.",
          en: "Change a team member's e-mail address under Settings, Team and she signs in with the new one from then on. Can't she sign in? Tap Edit, then Send new link.",
          es: "Si cambias el correo de un miembro en Ajustes, Equipo, desde entonces inicia sesión con el nuevo. ¿No consigue entrar? Toca Editar y luego Enviar enlace nuevo.",
        },
      },
    ],
  },
  {
    // 30-12-2026: verzoek Faisal. Elk apparaat meldt zich zelf (tabel
    // salon_computers); zie salonComputers.js.
    id: "2026-12-30a",
    date: "2026-12-30",
    title: { nl: "Zie waar de saloncomputer aanstaat", en: "See where salon computer is on", es: "Mira dónde está activo el ordenador del salón" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Bij Instellingen, Team zie je nu op welke andere apparaten de saloncomputer aanstaat, en wanneer Vellu daar het laatst open was. Mis je een apparaat? Ververs Vellu daar één keer.",
          en: "Under Settings, Team you now see which other devices have salon computer turned on, and when Vellu was last open there. Is a device missing? Refresh Vellu there once.",
          es: "En Ajustes, Equipo ahora ves en qué otros dispositivos está activo el ordenador del salón y cuándo se abrió Vellu allí por última vez. ¿Falta alguno? Actualiza Vellu allí una vez.",
        },
      },
    ],
  },
  {
    // 29-12-2026: bevestigingen en herinneringen die niet aankomen. Adressen uit
    // de RPC my_mail_problems; zie mailProblems.js en check-mail-delivery.
    id: "2026-12-29d",
    date: "2026-12-29",
    title: { nl: "Zie wie je mail niet krijgt", en: "See who doesn't get your emails", es: "Mira quién no recibe tus correos" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Komt een bevestiging of herinnering niet aan bij een klant? Dan zie je dat op je dashboard en bij de afspraak. Vraag met één tik via WhatsApp om een ander e-mailadres.",
          en: "Did a confirmation or reminder not reach a client? You now see that on your dashboard and on the appointment. Ask for another email address on WhatsApp with one tap.",
          es: "¿Una confirmación o un recordatorio no le llegó a un cliente? Ahora lo ves en tu panel y en la cita. Pide otro correo por WhatsApp con un toque.",
        },
      },
    ],
  },
  {
    // 29-12-2026: na de grote nieuwsbrief van een salon. Lijst uit de RPC
    // newsletter_undelivered; zie NewsletterUndelivered.jsx.
    id: "2026-12-29c",
    date: "2026-12-29",
    title: { nl: "Wie kreeg je nieuwsbrief niet?", en: "Who didn't get your newsletter?", es: "¿Quién no recibió tu boletín?" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Na een nieuwsbrief zie je bij Instellingen, Klanten, Nieuwsbrief welke klanten hem niet kregen. Stuur ze meteen een WhatsApp of zet het goede e-mailadres op hun klantprofiel.",
          en: "After a newsletter, go to Settings, Clients, Newsletter to see which clients didn't get it. Send them a WhatsApp right away or put the right email address on their client profile.",
          es: "Después de un boletín, en Ajustes, Clientes, Boletín ves qué clientes no lo recibieron. Escríbeles enseguida por WhatsApp o pon el correo correcto en su ficha.",
        },
      },
    ],
  },
  {
    // 29-12-2026: eigenaren drukten bij een teamlid op de zwevende Opslaan, die
    // haar niet bewaarde. Nu is dat de enige knop, ook voor een blokkade en een
    // uitzonderingsdag; zie openForms en saveUnsaved in OwnerApp.
    id: "2026-12-29b",
    date: "2026-12-29",
    title: { nl: "Eén Opslaan-knop", en: "One Save button", es: "Un solo botón Guardar" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Bewerk je in Instellingen een teamlid, een blokkade of een uitzonderingsdag, dan is er nog maar één Opslaan-knop: onderaan, met de naam erbij. Ga je weg zonder op te slaan, dan vraagt Vellu het eerst.",
          en: "When you edit a team member, a block or an exception day in Settings, there is now just one Save button: at the bottom, with the name next to it. If you leave without saving, Vellu asks first.",
          es: "Al editar en Ajustes a un miembro del equipo, un bloqueo o un día de excepción, ahora hay un solo botón Guardar: abajo, con el nombre al lado. Si sales sin guardar, Vellu te pregunta antes.",
        },
      },
    ],
  },
  {
    // 29-12-2026: idee van een salon. Alleen meldingen vanaf vandaag dragen de
    // link mee (book-appointment, cancel-appointment, prepay-watch); zie pushLink.js.
    id: "2026-12-29",
    date: "2026-12-29",
    title: { nl: "Van melding naar afspraak", en: "From notification to appointment", es: "De la notificación a la cita" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Tik op je telefoon op de melding van een nieuwe of geannuleerde afspraak en je ziet meteen die afspraak, op de goede dag in je agenda. Dit werkt voor nieuwe meldingen vanaf vandaag.",
          en: "Tap the notification of a new or cancelled appointment on your phone and you go straight to that appointment, on the right day in your calendar. This works for new notifications from today.",
          es: "Toca en tu móvil la notificación de una cita nueva o cancelada y verás enseguida esa cita, en el día correcto de tu agenda. Funciona con las notificaciones nuevas a partir de hoy.",
        },
      },
    ],
  },
  {
    // 28-12-2026: op een laptop met aanraakscherm (of na één keer "Gebruik de
    // camera") opende Scan product steeds de camera. Zie onComputer in scanInput.js.
    id: "2026-12-28b",
    date: "2026-12-28",
    title: { nl: "Scannen op de computer", en: "Scanning on a computer", es: "Escanear en el ordenador" },
    items: [
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Op sommige laptops opende Scan product de camera. Nu staat op elke computer eerst je barcodescanner klaar.",
          en: "On some laptops, Scan product opened the camera. Now every computer gets your barcode scanner ready first.",
          es: "En algunos portátiles, Escanear abría la cámara. Ahora en cualquier ordenador se prepara primero tu lector de códigos.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Komt er bij het scannen niets binnen? Na tien seconden zie je wat je kunt nakijken.",
          en: "Nothing coming in when you scan? After ten seconds you'll see what to check.",
          es: "¿No llega nada al escanear? A los diez segundos verás qué puedes revisar.",
        },
      },
    ],
  },
  {
    // 28-12-2026: knop "Scan product" met tekst naast elk zoekveld; het zoekveld
    // zegt alleen nog "typ" (Tammy Taylor Bonaire klikte in de balk om te scannen).
    id: "2026-12-28",
    date: "2026-12-28",
    title: { nl: "Een duidelijke scanknop", en: "A clear scan button", es: "Un botón de escaneo claro" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "In de Kassa en bij Voorraad tellen staat nu een knop Scan product naast de zoekbalk. Druk erop en je ziet wat je moet doen.",
          en: "Sales and stock counting now have a Scan product button next to the search bar. Press it and you'll see what to do.",
          es: "En Caja y al contar existencias hay ahora un botón para escanear junto al buscador. Púlsalo y verás qué hacer.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Ook in je productenlijst bij Instellingen kun je nu een product opzoeken door het te scannen.",
          en: "You can now also find a product in your product list under Settings by scanning it.",
          es: "Ahora también puedes buscar un producto en tu lista de Ajustes escaneándolo.",
        },
      },
    ],
  },
  {
    // 27-12-2026: vaste scanner werkt overal in de Kassa en bij Voorraad tellen
    // (src/scanInput.js), camera leest het hele beeld, gedeelde barcode = kiezen.
    id: "2026-12-27e",
    date: "2026-12-27",
    title: { nl: "Scannen met je barcodescanner", en: "Scan with your barcode scanner", es: "Escanea con tu lector de códigos" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Hangt er een barcodescanner aan je computer? Scan gewoon een product, in de Kassa of bij Voorraad tellen. Je hoeft nergens op te klikken.",
          en: "Got a barcode scanner on your computer? Just scan a product, in Sales or while counting stock. No need to click anything first.",
          es: "¿Tienes un lector de códigos en el ordenador? Escanea un producto, en Caja o al contar existencias. No hace falta pulsar nada.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Scannen met de camera gaat beter: de barcode hoeft niet meer precies in het midden.",
          en: "Scanning with the camera works better: the barcode no longer has to be exactly in the middle.",
          es: "Escanear con la cámara funciona mejor: el código ya no tiene que estar justo en el centro.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Hebben meer producten dezelfde barcode, dan kies je in de Kassa zelf het juiste.",
          en: "If several products share one barcode, you now pick the right one in Sales.",
          es: "Si varios productos comparten código, ahora eliges el correcto en Caja.",
        },
      },
    ],
  },
  {
    // 27-12-2026: Voorraad tellen (src/StockCount.jsx, count_product_stock).
    id: "2026-12-27d",
    date: "2026-12-27",
    title: { nl: "Voorraad tellen met je telefoon", en: "Count your stock with your phone", es: "Cuenta tus existencias con el teléfono" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Scan een product, tik in hoeveel er liggen en pak het volgende. Je vindt het bij Instellingen, Diensten & producten, Voorraad.",
          en: "Scan a product, enter how many there are and take the next one. You'll find it under Settings, Services & products, Stock.",
          es: "Escanea un producto, indica cuántos hay y pasa al siguiente. Está en Ajustes, Servicios y productos, Existencias.",
        },
      },
    ],
  },
  {
    // 27-12-2026: Diensten > dienst > "Prijs op aanvraag"
    // (services.price_on_request, isOnRequest in src/salonPage.js).
    id: "2026-12-27c",
    date: "2026-12-27",
    title: { nl: "Prijs op aanvraag", en: "Price on request", es: "Precio a consultar" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Zet een dienst op 'Prijs op aanvraag', bijvoorbeeld een cursus. Klanten zien dan een contactknop in plaats van een prijs en boeken hem niet zelf online.",
          en: "Set a service to 'Price on request', for example a course. Clients then see a contact button instead of a price and can't book it online themselves.",
          es: "Marca un servicio como 'Precio a consultar', por ejemplo un curso. Los clientes ven un botón de contacto en lugar del precio y no lo reservan online.",
        },
      },
    ],
  },
  {
    // 27-12-2026: Instellingen > Salon > Stijl > "Duur van behandelingen"
    // (profiles.duration_display, fmtDur in src/duration.js).
    id: "2026-12-27b",
    date: "2026-12-27",
    title: { nl: "Kies hoe klanten de duur zien", en: "Choose how clients see the duration", es: "Elige cómo ven la duración tus clientes" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Laat klanten 90 min zien, of 1 uur 30 min. Je kiest het bij Instellingen, Salon, Stijl.",
          en: "Show clients 90 min, or 1 h 30 min. You choose it under Settings, Salon, Style.",
          es: "Muestra a tus clientes 90 min o 1 h 30 min. Lo eliges en Ajustes, Salón, Estilo.",
        },
      },
    ],
  },
  {
    // 27-12-2026: nieuwsbrief in delen vanaf 501 ontvangers (send-newsletter,
    // newsletter_campaigns, pg_cron newsletter-parts-hourly). Eén druk op de
    // knop; kleine lijsten gaan nog in één keer.
    id: "2026-12-27",
    date: "2026-12-27",
    title: { nl: "Nieuwsbrief naar een grote klantenlijst", en: "Newsletter to a large client list", es: "Boletín para una lista grande de clientes" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Heb je meer dan 500 klanten? Dan verstuurt Vellu je nieuwsbrief vanzelf in delen, elke dag een deel. Je drukt één keer op versturen en ziet hoe ver hij is.",
          en: "More than 500 clients? Vellu now sends your newsletter in parts by itself, one part a day. You press send once and can see how far it is.",
          es: "¿Más de 500 clientes? Vellu envía tu boletín por partes de forma automática, una parte cada día. Pulsas enviar una sola vez y ves cuánto falta.",
        },
      },
    ],
  },
  {
    // 26-12-2026: duur in uren en minuten (src/DurationInput.jsx, src/duration.js):
    // diensten, opties, extra's, afspraak bewerken, prijslijst inlezen, staff-app.
    id: "2026-12-26",
    date: "2026-12-26",
    title: { nl: "Duur in uren en minuten", en: "Duration in hours and minutes", es: "Duración en horas y minutos" },
    items: [
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Je kunt een duur nu invullen in uren en minuten, bijvoorbeeld 1 uur 30.",
          en: "You can now fill in a duration in hours and minutes, for example 1 hour 30.",
          es: "Ahora puedes indicar la duración en horas y minutos, por ejemplo 1 hora 30.",
        },
      },
    ],
  },
  {
    // 25-12-2026: tik op een tijd in de dagweergave = formulier op die tijd
    // (src/dayTap.js, TTNB). Uurlabels links werken ook als dat uur bezet is.
    id: "2026-12-25",
    date: "2026-12-25",
    title: { nl: "Tik op een tijd om in te plannen", en: "Tap a time to book", es: "Toca una hora para reservar" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Klik of tik in de dagweergave op een tijd en de nieuwe afspraak opent op die tijd.",
          en: "Click or tap a time in the day view and the new appointment opens at that time.",
          es: "Haz clic o toca una hora en la vista de día y la cita nueva se abre a esa hora.",
        },
      },
    ],
  },
  {
    // 19-12-2026: prijslijst ververst zich in de eigenaar- en medewerkers-app
    // (terug in de app, elke 10 min, bij het openen van "+ Afspraak"); open
    // bewerkvensters blijven gespaard (src/catalogSync.js). "+ Afspraak"
    // weigert een intussen verwijderde dienst/optie/extra. Medewerkers zien hun
    // diensten in de sleepvolgorde van de salon. Teamprijs "12." wiste de prijs.
    id: "2026-12-19",
    date: "2026-12-19",
    title: { nl: "Prijzen blijven bij", en: "Prices stay up to date", es: "Los precios se mantienen al día" },
    items: [
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Is een prijs of dienst aangepast op een ander apparaat? Kom je terug in de app, dan zie je de nieuwe prijs zonder te herladen, ook als je zelf een afspraak inplant. Wat je aan het bewerken bent blijft staan; alleen als juist dat elders is gewijzigd, sluit het met een melding.",
          en: "Price or service changed on another device? When you come back to the app you see the new price without reloading, also when you book an appointment yourself. Whatever you are editing stays open; only if that exact item was changed elsewhere does it close, with a message.",
          es: "¿Se ha cambiado un precio o un servicio en otro dispositivo? Al volver a la app ves el precio nuevo sin recargar, también al crear tú una cita. Lo que estás editando sigue abierto; solo si justo eso se cambió en otro lugar, se cierra con un aviso.",
        },
      },
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Plan je zelf een afspraak in met een dienst, optie of extra die intussen is verwijderd? De app zegt dat nu meteen en je kiest opnieuw.",
          en: "Booking an appointment yourself with a service, option or extra that has since been deleted? The app now tells you right away and you pick again.",
          es: "¿Creas tú una cita con un servicio, opción o extra que ya se ha eliminado? Ahora la app te avisa enseguida y eliges de nuevo.",
        },
      },
      {
        kind: "improved", audience: ["staff"],
        text: {
          nl: "Je diensten staan in dezelfde volgorde als bij de salon.",
          en: "Your services are listed in the same order as the salon's.",
          es: "Tus servicios aparecen en el mismo orden que en el salón.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Een onvolledige teamprijs (zoals '12.') wist de prijs van dat teamlid niet meer. Je ziet 'Ongeldige prijs' en de bewaarde prijs blijft staan.",
          en: "An incomplete team price (such as '12.') no longer deletes that team member's price. You see 'Invalid price' and the saved price stays.",
          es: "Un precio de equipo incompleto (como '12.') ya no borra el precio de esa persona. Ves 'Precio no válido' y el precio guardado se mantiene.",
        },
      },
    ],
  },
  {
    // 12-12-2026 (verzoek Get Niq'd Up): stempelkaart voor de klant
    // (vellu.cc/card/<token>, knop in de klantmails en deelknop op de
    // klantkaart), stempels met de hand (+1/-1, papieren kaart) en de
    // instelling "Code op de kaart van de klant".
    id: "2026-12-12c",
    date: "2026-12-12",
    title: { nl: "Stempelkaart voor je klanten", en: "A loyalty card for your clients", es: "Tarjeta de fidelidad para tus clientes" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Je klanten zien hun eigen stempelkaart: de stempels, hoeveel bezoeken nog, en hun code. De link staat in de bevestiging, de herinnering en de reviewmail; op de klantkaart kopieer je hem of stuur je hem via WhatsApp.",
          en: "Your clients can see their own loyalty card: their stamps, how many visits to go, and their code. The link is in the confirmation, reminder and review emails; on the client card you can copy it or send it via WhatsApp.",
          es: "Tus clientes ven su propia tarjeta de fidelidad: sus sellos, cuántas visitas faltan y su código. El enlace está en los correos de confirmación, recordatorio y reseña; en la ficha del cliente lo copias o lo envías por WhatsApp.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Stempels met de hand: zet op de klantkaart een vergeten stempel erbij of eraf, of neem een papieren kaart over. Is de kaart daarmee vol, dan krijgt de klant meteen de code.",
          en: "Stamps by hand: on the client card, add or remove a forgotten stamp, or carry over a paper card. If that fills the card, the client gets the code right away.",
          es: "Sellos a mano: en la ficha del cliente añade o quita un sello olvidado, o pasa una tarjeta de papel. Si con eso se completa la tarjeta, el cliente recibe el código enseguida.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Kies of de code meteen op de stempelkaart van de klant staat, of alleen in de mail (Instellingen > Klanten & marketing > Stempelkaart).",
          en: "Choose whether the code shows on the client's loyalty card right away, or only in the email (Settings > Clients & marketing > Loyalty card).",
          es: "Elige si el código aparece enseguida en la tarjeta del cliente o solo en el correo (Ajustes > Clientes y marketing > Tarjeta de fidelidad).",
        },
      },
    ],
  },
  {
    // 12-12-2026 (feedback Get Niq'd Up): moment van de reviewmail instelbaar
    // (profiles.review_request_delay, vroege run send-followups elk kwartier).
    id: "2026-12-12b",
    date: "2026-12-12",
    title: { nl: "Kies wanneer de reviewmail gaat", en: "Choose when the review email goes out", es: "Elige cuándo sale el correo de reseña" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Kies zelf wanneer klanten de mail met de reviewlink krijgen: direct na het bezoek, 2 uur later, een eigen aantal uren (tot 12) of de dag erna (Instellingen > Klanten & marketing > Reviews). Alle keuzes behalve ‘de dag erna’ gelden alleen voor afspraken die je op Voltooid zet.",
          en: "Choose when clients get the email with the review link: right after the visit, 2 hours later, your own number of hours (up to 12) or the next day (Settings > Clients & marketing > Reviews). All options except ‘the next day’ only apply to appointments you mark as Completed.",
          es: "Elige cuándo reciben tus clientes el correo con el enlace de reseña: justo después de la visita, 2 horas después, el número de horas que quieras (hasta 12) o al día siguiente (Ajustes > Clientes y marketing > Reseñas). Todas las opciones menos «al día siguiente» solo se aplican a las citas que marcas como completadas.",
        },
      },
    ],
  },
  {
    // 12-12-2026 (feedback Get Niq'd Up): codes in de salon afboeken (klantkaart
    // + Instellingen > Persoonlijke codes, RPC mark_discount_code_used), dagen
    // binnen de minimale boektermijn als "te vroeg" op de boekingspagina, en de
    // stempelkaart in de mail na een bezoek telt zoals de klantkaart.
    id: "2026-12-12a",
    date: "2026-12-12",
    title: { nl: "Codes afboeken in de salon", en: "Mark codes as used in the salon", es: "Marca códigos como usados en el salón" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Wisselt een klant een stempelkaart- of verjaardagscode in de salon in? Tik op Markeer als gebruikt (op de klantkaart of bij Persoonlijke codes), dan werkt hij online niet meer. Per ongeluk getikt? Dan zet je hem met één tik weer open.",
          en: "Client redeems a loyalty or birthday code in the salon? Tap Mark as used (on the client card or under Personal codes) and it no longer works online. Tapped by mistake? One tap reopens it.",
          es: "¿Un cliente canjea su código de fidelidad o de cumpleaños en el salón? Toca Marcar como usado (en la ficha del cliente o en Códigos personales) y ya no funciona online. ¿Fue un error? Con un toque vuelve a estar abierto.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Dagen binnen je minimale boektermijn staan op je boekingspagina nu als 'te vroeg' in plaats van 'gesloten', met een regel dat klanten je kunnen benaderen als ze eerder willen.",
          en: "Days within your minimum booking notice now show as 'too soon' on your booking page instead of 'closed', with a line inviting clients to contact you if they need it sooner.",
          es: "Los días dentro de tu plazo mínimo de reserva ahora aparecen como 'aún no' en tu página de reservas en lugar de 'cerrado', con una línea que invita a los clientes a contactarte si lo necesitan antes.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "De stempelkaart in de mail na een bezoek telt nu precies zoals de klantkaart in de app.",
          en: "The loyalty card in the email after a visit now counts exactly like the client card in the app.",
          es: "La tarjeta de fidelidad del correo después de una visita ahora cuenta exactamente igual que la ficha del cliente en la app.",
        },
      },
    ],
  },
  {
    // 11-12-2026: in de app op het beginscherm schoof de hele app ~125px
    // omhoog en bleef zo hangen na een veeg over de onderbalk (Kassa). De
    // pagina kan nu niet meer meebewegen; verschuift hij toch, dan zet de app
    // hem zelf terug.
    id: "2026-12-11b",
    date: "2026-12-11",
    title: { nl: "Onderbalk loopt niet meer vast", en: "Bottom bar no longer gets stuck", es: "La barra inferior ya no se bloquea" },
    items: [
      {
        kind: "fix", audience: ["owner", "staff"],
        text: {
          nl: "Vegen over de onderbalk in de app op je beginscherm schuift de app niet meer omhoog en laat hem niet meer vastlopen.",
          en: "Swiping on the bottom bar in the app on your home screen no longer pushes the app up or leaves it stuck.",
          es: "Deslizar sobre la barra inferior de la app en tu pantalla de inicio ya no desplaza la app hacia arriba ni la deja bloqueada.",
        },
      },
    ],
  },
  {
    // 11-12-2026: Instellingen in een nieuwe opmaak: kaarten per onderwerp met
    // korte uitleg + "Meer uitleg", een lijst met onderdelen (computer: links,
    // telefoon: plakbalk bovenaan) en de Opslaan-knop in de salonkleur.
    // Alle instellingen zijn gebleven.
    id: "2026-12-11a",
    date: "2026-12-11",
    title: { nl: "Nieuwe Instellingen", en: "New Settings", es: "Nuevos Ajustes" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Instellingen zijn overzichtelijker: per onderwerp een kaart met korte uitleg, en meer uitleg met één tik. Alle instellingen zijn er nog.",
          en: "Settings are easier to scan: one card per topic with a short explanation, and more detail with one tap. Every setting is still there.",
          es: "Los ajustes son más claros: una tarjeta por tema con una explicación breve, y más detalle con un toque. Siguen todos los ajustes.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Spring direct naar een onderdeel: op de computer via de lijst links, op de telefoon via de knoppen bovenaan, die blijven staan als je scrolt.",
          en: "Jump straight to a section: on a computer from the list on the left, on your phone from the buttons at the top, which stay in place as you scroll.",
          es: "Ve directo a una sección: en el ordenador desde la lista de la izquierda, en el teléfono con los botones de arriba, que se quedan fijos al desplazarte.",
        },
      },
    ],
  },
  {
    // 10-12-2026: saloncomputer op slot: Kassa-tab Overzicht (dagcijfers,
    // verkopen, kasboek, voorraad, kadobonnen, rapporten) vraagt de pincode;
    // Verkopen blijft open, met "Kadobon afboeken" op code.
    id: "2026-12-10n",
    date: "2026-12-10",
    title: { nl: "Saloncomputer: Kassa-overzicht op slot", en: "Salon computer: Sales overview locked", es: "Ordenador del salón: resumen de Caja bloqueado" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Staat de saloncomputer op slot, dan vraagt het Overzicht in de Kassa de pincode. Verkopen en afrekenen werken gewoon, en een kadobon afboeken kan op code.",
          en: "When the salon computer is locked, the Overview in Sales asks for the PIN. Selling and checkout keep working, and a gift card can be deducted by its code.",
          es: "Con el ordenador del salón bloqueado, el Resumen en Caja pide el PIN. Vender y cobrar siguen funcionando, y una tarjeta regalo se puede descontar con su código.",
        },
      },
    ],
  },
  {
    // 10-12-2026: saloncomputer op slot: Klanten toont bij een open rekening
    // geen bedragen meer (label, blok Nog te ontvangen, korting/kadobon in
    // verkoopnamen); Betaling registreren filtert Facturen pas na de pincode.
    id: "2026-12-10m",
    date: "2026-12-10",
    title: { nl: "Saloncomputer: open bedragen verborgen", en: "Salon computer: open balances hidden", es: "Ordenador del salón: saldos pendientes ocultos" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Staat de saloncomputer op slot, dan toont Klanten bij een open rekening alleen nog \"Open bedrag\" en de posten, zonder bedragen. Betaling registreren vraagt eerst de pincode.",
          en: "When the salon computer is locked, Clients shows only \"Open balance\" and the items for an unpaid account, without amounts. Record payment asks for the PIN first.",
          es: "Con el ordenador del salón bloqueado, Clientes muestra solo \"Pendiente\" y las partidas de una cuenta abierta, sin importes. Registrar pago pide primero el PIN.",
        },
      },
    ],
  },
  {
    // 10-12-2026: Klanten opnieuw opgebouwd: filters + sortering, rijen met
    // labels en volgende/laatste bezoek, klantkaart als eigen pagina (telefoon)
    // of naast de lijst (computer), Opnieuw boeken, geschiedenis per jaar.
    id: "2026-12-10l",
    date: "2026-12-10",
    title: { nl: "Nieuwe Klanten", en: "New Clients screen", es: "Nueva pantalla de Clientes" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Filter je klanten op Aan de beurt, Nieuw, Vaste klanten, Open bedrag, Jarig of Zakelijk, en sorteer op laatste bezoek, naam, bezoeken of besteding.",
          en: "Filter your clients by Due, New, Regulars, Open balance, Birthdays or Business, and sort by last visit, name, visits or amount spent.",
          es: "Filtra tus clientes por Toca volver, Nuevos, Habituales, Pendiente, Cumpleaños o Empresa, y ordénalos por última visita, nombre, visitas o gasto.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Elke klant heeft nu een eigen kaart: volgende afspraak, notities en allergieën, de stempelkaart en alle bezoeken per jaar. Op de computer staat die kaart naast je lijst.",
          en: "Every client now has their own card: next appointment, notes and allergies, the stamp card and every visit by year. On a computer the card sits next to your list.",
          es: "Cada cliente tiene ahora su propia ficha: próxima cita, notas y alergias, la tarjeta de sellos y todas las visitas por año. En el ordenador la ficha aparece junto a tu lista.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Met Opnieuw boeken maak je meteen een afspraak voor deze klant, met de dienst en het teamlid van vorige keer al ingevuld.",
          en: "Book again creates an appointment for this client right away, with last time's service and team member already filled in.",
          es: "Con Reservar de nuevo creas al momento una cita para esta clienta, con el servicio y la persona del equipo de la última vez ya elegidos.",
        },
      },
    ],
  },
  {
    // 10-12-2026: melding "mogelijke duplicates" strenger (src/clientDupes.js).
    id: "2026-12-10k",
    date: "2026-12-10",
    title: { nl: "Minder valse dubbelen", en: "Fewer false duplicates", es: "Menos duplicados falsos" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Klanten: de melding \"mogelijke duplicates\" toont alleen nog kaarten die echt op elkaar lijken: dezelfde naam, of hetzelfde nummer met dezelfde voornaam. Gezinsleden die één nummer delen, en een nummer dat bij 5 of meer klanten staat (zoals een bedrijfs- of salonnummer), tellen niet meer mee.",
          en: "Clients: the \"possible duplicates\" notice now only shows cards that really look alike: the same name, or the same number with the same first name. Family members sharing one number, and a number used by 5 or more clients (such as a company or salon number), no longer count.",
          es: "Clientes: el aviso de \"posibles duplicados\" ahora solo muestra fichas que de verdad se parecen: el mismo nombre, o el mismo número con el mismo nombre de pila. Los familiares que comparten un número, y un número que tienen 5 o más clientes (como el de una empresa o del salón), ya no cuentan.",
        },
      },
    ],
  },
  {
    // 10-12-2026: nieuwe lettertypen in de salon- en medewerkers-app: Oswald
    // (titels, getallen, logo) en DM Sans (tekst). Boekingspagina ongewijzigd.
    id: "2026-12-10j",
    date: "2026-12-10",
    title: { nl: "Nieuwe letters", en: "New typefaces", es: "Nuevas tipografías" },
    items: [
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Vellu heeft nieuwe letters: titels en bedragen zijn strakker en beter leesbaar, en de gewone tekst is rustiger. Je boekingspagina blijft zoals hij is.",
          en: "Vellu has new typefaces: titles and amounts are crisper and easier to read, and regular text is calmer. Your booking page stays as it is.",
          es: "Vellu tiene nuevas tipografías: los títulos y los importes son más nítidos y fáciles de leer, y el texto normal es más tranquilo. Tu página de reservas se queda como está.",
        },
      },
    ],
  },
  {
    // 10-12-2026: Kassa opnieuw ingedeeld: tabs Verkopen/Overzicht, Vaak
    // verkocht, kadobon als tegel, mandje met inklapbare extra's, afrekenbalk
    // op de telefoon.
    id: "2026-12-10i",
    date: "2026-12-10",
    title: { nl: "Nieuwe Kassa", en: "New Sales screen", es: "Nueva Caja" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "De Kassa heeft nu twee tabs. Verkopen is alleen voor de balie: je vaakst verkochte producten staan vooraan, de kadobon is een eigen tegel en op je telefoon reken je af via de balk onderaan.",
          en: "Sales now has two tabs. Sell is just for the counter: your best sellers come first, the gift card has its own tile and on your phone you check out from the bar at the bottom.",
          es: "La Caja ahora tiene dos pestañas. Vender es solo para el mostrador: tus productos más vendidos salen primero, la tarjeta regalo tiene su propia casilla y en el móvil cobras desde la barra de abajo.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Onder Overzicht zie je per dag wat je verkocht hebt, contant en bij afspraken, met je voorraad, kadobonnen, kasboek en verkooprapporten bij elkaar.",
          en: "Overview shows what you sold each day, in cash and with appointments, with your stock, gift cards, cash book and sales reports in one place.",
          es: "En Resumen ves lo que vendiste cada día, en efectivo y con citas, junto con tu inventario, tarjetas regalo, libro de caja e informes de ventas.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Tik je een uitverkocht product aan, dan vraagt de Kassa eerst of je het toch wilt verkopen.",
          en: "Tap a sold-out product and Sales first asks whether you want to sell it anyway.",
          es: "Si tocas un producto agotado, la Caja te pregunta primero si quieres venderlo de todos modos.",
        },
      },
    ],
  },
  {
    // 10-12-2026: Dashboard opnieuw opgebouwd (DashboardView.jsx): Even
    // regelen, Vandaag als tijdlijn, cijferstrook gelijk aan Analytics, alle
    // snelle acties gebleven.
    id: "2026-12-10h",
    date: "2026-12-10",
    title: { nl: "Nieuw dashboard", en: "New dashboard", es: "Nuevo panel" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Je dashboard laat nu zien wat er vandaag speelt: je dag als tijdlijn met de volgende klant bovenaan en je vrije gaten. Tik op een afspraak voor alle knoppen.",
          en: "Your dashboard now shows what's happening today: your day as a timeline with the next client highlighted and your free gaps. Tap an appointment for all the buttons.",
          es: "Tu panel ahora muestra lo que pasa hoy: tu día como línea de tiempo, con la siguiente clienta destacada y tus huecos libres. Toca una cita para ver todos los botones.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Onder 'Even regelen' staat wat nog aandacht vraagt: afspraken die je nog niet hebt afgerond, geld dat nog binnen moet komen, de wachtlijst en klanten die aan de beurt zijn.",
          en: "'To do' lists what still needs attention: appointments you haven't completed yet, money still to come in, the waitlist and clients who are due for a visit.",
          es: "En 'Pendiente' ves lo que aún necesita atención: citas que todavía no has completado, dinero por cobrar, la lista de espera y clientes a quienes les toca volver.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "De omzet van deze week en maand op je dashboard telt nu precies zoals in Analytics. Alle grafieken en de populaire diensten vind je in Analytics.",
          en: "This week's and this month's revenue on your dashboard now count exactly as in Analytics. All charts and your popular services are in Analytics.",
          es: "Los ingresos de esta semana y este mes en tu panel ahora se calculan igual que en Estadísticas. Todos los gráficos y los servicios más populares están en Estadísticas.",
        },
      },
    ],
  },
  {
    // 10-12-2026: "Zin toevoegen" bij een nog lege taal zette alleen Vellu's
    // zin in die taal (auranails: Nederlands beleid = één zin). Nu vertaalt
    // Opslaan de eigen tekst en laat Vellu's zinnen letterlijk op hun plek; een
    // vertaling met alleen die zinnen vult Opslaan aan uit de eigen tekst.
    id: "2026-12-10g",
    date: "2026-12-10",
    title: { nl: "Boekingsbeleid in elke taal compleet", en: "Your booking policy, complete in every language", es: "Tu política de reservas, completa en cada idioma" },
    items: [
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Zette je de no-show- of annuleringszin in je beleid terwijl een andere taal nog leeg was, dan kreeg die taal alleen die ene zin. Nu krijgt die taal bij Opslaan je hele beleid, vertaald, met de zin op dezelfde plek. Had een vertaling alleen zo'n zin, dan vult Opslaan de rest aan vanuit je eigen tekst. Een nieuw percentage of een nieuwe termijn verandert nu ook in de vertalingen meteen mee.",
          en: "If you added the no-show or cancellation sentence while another language was still empty, that language only got that one sentence. Now, when you save, it gets your whole policy, translated, with the sentence in the same place. If a translation only had such a sentence, Save fills in the rest from your own text. A new percentage or deadline now also updates right away in the translations.",
          es: "Si añadías la frase de ausencias o de cancelación cuando otro idioma aún estaba vacío, ese idioma solo recibía esa frase. Ahora, al guardar, recibe toda tu política, traducida, con la frase en el mismo lugar. Si una traducción solo tenía esa frase, Guardar completa el resto a partir de tu propio texto. Un nuevo porcentaje o plazo ahora también cambia al momento en las traducciones.",
        },
      },
    ],
  },
  {
    // 10-12-2026: Analytics opnieuw opgebouwd (AnalyticsView.jsx +
    // analyticsData.js): één periodekeuze met vergelijking, tabs Overzicht /
    // Agenda / Klanten / Team.
    id: "2026-12-10f",
    date: "2026-12-10",
    title: { nl: "Nieuwe Analytics", en: "New Analytics", es: "Nuevas estadísticas" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Analytics is vernieuwd. Kies een week, maand, kwartaal, jaar of eigen periode en zie meteen hoe die zich verhoudt tot de periode ervoor.",
          en: "Analytics has been redesigned. Pick a week, month, quarter, year or your own dates and see right away how it compares with the period before.",
          es: "Hemos renovado las estadísticas. Elige una semana, un mes, un trimestre, un año o tus propias fechas y ve al momento cómo se compara con el periodo anterior.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Onder Agenda zie je hoe vol de komende twee weken staan, je rustigste dag met de vrije plekken om te delen, en op welke uren het meestal druk is.",
          en: "Under Agenda you see how full the next two weeks are, your quietest day with its open slots to share, and which hours are usually busy.",
          es: "En Agenda ves qué tan llenas están las próximas dos semanas, tu día más tranquilo con los huecos libres para compartir y a qué horas suele haber más trabajo.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Onder Klanten zie je hoeveel klanten terugkomen, wie er weer aan de beurt is (met een WhatsApp-knop) en wie je vaste klanten zijn.",
          en: "Under Clients you see how many clients come back, who is due for a visit (with a WhatsApp button) and who your regulars are.",
          es: "En Clientes ves cuántos clientes vuelven, a quién le toca volver (con un botón de WhatsApp) y quiénes son tus clientes habituales.",
        },
      },
    ],
  },
  {
    // 10-12-2026 (TTNB Den Haag): naast 10/20/25/50/100% nu ook "Anders" bij de
    // no-show-vergoeding: elk heel percentage van 1 tot en met 100.
    id: "2026-12-10e",
    date: "2026-12-10",
    title: { nl: "Eigen percentage voor no-shows", en: "Your own no-show percentage", es: "Tu propio porcentaje por ausencia" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Bij de no-show-vergoeding kun je nu ook Anders kiezen en zelf een percentage invullen, van 1 tot en met 100. Staat de no-show-zin van Vellu in je boekingsbeleid, dan verandert die meteen mee.",
          en: "For the no-show fee you can now choose Custom and enter your own percentage, from 1 to 100. If Vellu's no-show sentence is in your booking policy, it changes with it right away.",
          es: "En la tarifa por ausencia ahora puedes elegir Otro y escribir tu propio porcentaje, del 1 al 100. Si la frase de ausencias de Vellu está en tu política de reservas, cambia al momento.",
        },
      },
    ],
  },
  {
    // 10-12-2026 (TTNB Den Haag): onder het boekingsbeleid stond in de Engelse
    // app alleen "Auto-translated to Dutch" en "Edit NL version", alsof er geen
    // Spaanse versie was (die was er wel). AutoTranslateField toont en bewerkt
    // nu beide andere talen, overal waar het veld een Spaanse kolom heeft.
    id: "2026-12-10d",
    date: "2026-12-10",
    title: { nl: "Ook de Spaanse versie bewerken", en: "Edit the Spanish version too", es: "Edita también las otras versiones" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Je boekingsbeleid, diensten en producten worden automatisch vertaald naar Engels en Spaans. Onder elk veld kun je nu allebei de vertalingen openen en zelf aanpassen. Wat je daar zelf aanpast, blijft zoals je het schreef. Verander je daarna je eigen tekst, of kloppen de percentages of uren na een nieuwe instelling niet meer, dan vertaalt Vellu opnieuw.",
          en: "Your booking policy, services and products are translated into Dutch and Spanish automatically. Below each field you can now open either translation and edit it yourself. What you change there stays as you wrote it. If you later change your own text, or a new setting makes its percentages or hours out of date, Vellu translates it again.",
          es: "Tu política de reservas, servicios y productos se traducen automáticamente al neerlandés y al inglés. Debajo de cada campo ahora puedes abrir cualquiera de las dos traducciones y editarla tú. Lo que cambies ahí se queda tal como lo escribiste. Si luego cambias tu propio texto, o un ajuste nuevo deja desfasados sus porcentajes u horas, Vellu lo vuelve a traducir.",
        },
      },
    ],
  },
  {
    // 10-12-2026: bij openen/verversen wisselde het scherm tussen licht en
    // donker (donkere spinner, dan lichte app). Nu één opstartscherm in het
    // gekozen thema (index.html + AppSplash in shared.jsx).
    id: "2026-12-10c",
    date: "2026-12-10",
    title: { nl: "Rustiger opstarten", en: "Calmer start-up", es: "Inicio más tranquilo" },
    items: [
      {
        kind: "fix", audience: ["owner", "staff"],
        text: {
          nl: "Bij het openen en verversen van Vellu flitst het scherm niet meer tussen licht en donker. Je ziet één rustig laadscherm in je eigen thema tot alles klaarstaat.",
          en: "Opening or refreshing Vellu no longer flashes between light and dark. You see one calm loading screen in your own theme until everything is ready.",
          es: "Al abrir o actualizar Vellu la pantalla ya no parpadea entre claro y oscuro. Ves una sola pantalla de carga en tu propio tema hasta que todo está listo.",
        },
      },
    ],
  },
  {
    // 10-12-2026, vervolg op 2026-12-10a: dezelfde opbouw voor de uitzonderingsdagen.
    id: "2026-12-10b",
    date: "2026-12-10",
    title: { nl: "Overzichtelijke uitzonderingsdagen", en: "Tidier exception days", es: "Días de excepción más claros" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Ook bij Uitzonderingsdagen zie je eerst de volgende 5, de rest met één tik. Kies een teamlid om alleen de dagen te zien die voor haar of hem gelden.",
          en: "Exception days now also show the next 5 first, the rest with one tap. Pick a team member to see only the days that apply to them.",
          es: "En Días de excepción también ves primero los 5 próximos, el resto con un toque. Elige a alguien del equipo para ver solo los días que le afectan.",
        },
      },
    ],
  },
  {
    // 10-12-2026 (TTNB Den Haag): de lijst "Blokkeer dagen of tijden" werd
    // met tientallen tijdblokkades van Esther en Lady onoverzichtelijk lang.
    id: "2026-12-10a",
    date: "2026-12-10",
    title: { nl: "Overzichtelijke blokkadelijst", en: "Tidier list of blocked times", es: "Lista de bloqueos más clara" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Bij Blokkeer dagen of tijden zie je eerst de volgende 5 blokkades, de rest met één tik. Kies een teamlid om alleen de blokkades te zien die voor haar of hem gelden.",
          en: "Under Block days or times you now see the next 5 blocks first, the rest with one tap. Pick a team member to see only the blocks that apply to them.",
          es: "En Bloquear días u horarios ves primero los 5 próximos bloqueos, el resto con un toque. Elige a alguien del equipo para ver solo los bloqueos que le afectan.",
        },
      },
    ],
  },
  {
    // 09-12-2026 (TTNB Den Haag, vervolg op 2026-12-09a): "+ Afspraak" waarschuwt
    // nu als het gekozen teamlid op dat moment niet werkt (Lady werkt op dinsdag
    // alleen 14:00-17:00). Online boeken en verplaatsen weigerden dat al.
    id: "2026-12-09b",
    date: "2026-12-09",
    title: { nl: "Melding als een teamlid dan niet werkt", en: "Heads-up when a team member is off", es: "Aviso si alguien del equipo no trabaja" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Plan je zelf een afspraak in bij een teamlid dat op dat moment niet werkt? Je krijgt nu eerst een melding met de werktijden van dat teamlid. Toch boeken kan nog steeds.",
          en: "Booking an appointment yourself with a team member who isn't working at that time? You now get a heads-up with their working hours first. You can still book anyway.",
          es: "¿Creas tú una cita con alguien del equipo que no trabaja a esa hora? Ahora primero ves un aviso con su horario. Puedes reservar igual.",
        },
      },
    ],
  },
  {
    // 09-12-2026 (TTNB Den Haag): "+ Afspraak" zei "de salon is die dag
    // gesloten — Toch boeken?" op een dinsdag waarop Esther werkte. Team-salon
    // met alle salonuren op gesloten; de controle keek alleen naar de salonuren
    // en niet naar de werktijden van het team (zoals online boeken wel doet).
    // De dagstrook in de agenda had hetzelfde: elke dag grijs.
    id: "2026-12-09a",
    date: "2026-12-09",
    title: { nl: "Juiste werkdagen bij een team", en: "Correct workdays for teams", es: "Días de trabajo correctos en equipos" },
    items: [
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Plant je zelf een afspraak in? De app zegt niet meer dat de salon die dag gesloten is als iemand uit je team dan werkt. In de agenda staan die dagen ook niet meer grijs.",
          en: "Booking an appointment yourself? The app no longer says the salon is closed that day when someone on your team is working. Those days no longer show greyed out in your calendar either.",
          es: "¿Creas tú una cita? La app ya no dice que el salón está cerrado ese día si alguien de tu equipo trabaja. En la agenda esos días ya no aparecen en gris.",
        },
      },
    ],
  },
  {
    // 08-12-2026: laatste mails in de nieuwe opmaak. Klantmails buiten
    // send-emails via _shared/clientMail.ts (verjaardag, stempelkaart,
    // reviewvraag, reviewlink, "we missen je", nieuwsbrief); mails van Vellu
    // aan de salon via _shared/teamMail.ts (abonnement, proef, factuur,
    // dagoverzicht, beoordeling Vellu) en de teamuitnodiging. Gaat het op een
    // latere dag live: id/date naar die dag (hoger dan live).
    id: "2026-12-08c",
    date: "2026-12-08",
    title: { nl: "Alle mails in een nieuw jasje", en: "All emails, freshly designed", es: "Todos los correos con nuevo diseño" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "De verjaardagsmail, de stempelkaart, de reviewvraag, de 'we missen je'-mail en je nieuwsbrief hebben nu dezelfde opmaak als je bevestigingsmails: met je logo en je eigen kleur, ook in donkere modus.",
          en: "The birthday email, loyalty card, review request, 'we miss you' email and your newsletter now look like your confirmation emails: with your logo and your own colour, also in dark mode.",
          es: "El correo de cumpleaños, la tarjeta de fidelidad, la petición de reseña, el correo 'te echamos de menos' y tu boletín ahora tienen el mismo diseño que tus confirmaciones: con tu logo y tu color, también en modo oscuro.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Mails van Vellu aan jou (abonnement, proefperiode, factuur, dagoverzicht) zijn korter en makkelijker te scannen.",
          en: "Emails from Vellu to you (subscription, trial, invoice, daily overview) are shorter and easier to scan.",
          es: "Los correos de Vellu para ti (suscripción, prueba, factura, resumen del día) son más cortos y fáciles de leer.",
        },
      },
    ],
  },
  {
    // 08-12-2026 (idee E na Get Niq'd Up): de betaalmails (betaling niet
    // gelukt, jaarabonnement loopt af, proef eindigt/afgelopen) hebben een
    // persoonlijke betaallink www.vellu.cc/pay/<token>, 7 dagen geldig, zonder
    // inloggen (edge function pay-link, src/PayLink.jsx). Eigen id, niet in
    // 2026-12-08a: wie dat blok al zag, krijgt dit punt anders nooit te zien.
    // Gaat het op een latere dag live: id/date naar die dag (hoger dan live).
    id: "2026-12-08b",
    date: "2026-12-08",
    title: { nl: "Betalen zonder in te loggen", en: "Pay without signing in", es: "Pagar sin iniciar sesión" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Betaling niet gelukt, of loopt je proef of jaarabonnement af? De knop in de mail van Vellu brengt je meteen naar de betaalpagina, ook als je niet bent ingelogd. De knop werkt 7 dagen.",
          en: "Payment didn't go through, or is your trial or yearly plan ending? The button in the email from Vellu takes you straight to payment, even if you're not signed in. The button works for 7 days.",
          es: "¿Un pago no se completó, o termina tu prueba o tu plan anual? El botón del correo de Vellu te lleva directo al pago, aunque no hayas iniciado sesión. El botón funciona durante 7 días.",
        },
      },
    ],
  },
  {
    // 08-12-2026 (Get Niq'd Up): login get.niqdup@gmail.com, herstelaanvraag op
    // getniqdup@gmail.com kwam nooit aan. Nu: Gmail-bewuste herstellink
    // (request-password-reset), login-adres in herstel- en platformmails, knop
    // in Abonnement & account, eerlijkere teksten op het inlogscherm.
    id: "2026-12-08a",
    date: "2026-12-08",
    title: { nl: "Makkelijker weer inloggen", en: "Easier to get back in", es: "Volver a entrar es más fácil" },
    items: [
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Wachtwoord vergeten? De herstellink komt nu ook aan als je je Gmail-adres met of zonder puntje intypt. De mail laat zien met welk adres je inlogt.",
          en: "Forgot your password? The reset link now also arrives if you type your Gmail address with or without a dot. The email shows which address you sign in with.",
          es: "¿Olvidaste tu contraseña? El enlace ahora también llega si escribes tu dirección de Gmail con o sin punto. El correo muestra con qué dirección inicias sesión.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Ingelogd maar je wachtwoord kwijt? Stuur jezelf een herstellink via Instellingen > Abonnement & account, zonder uit te loggen.",
          en: "Signed in but lost your password? Send yourself a reset link under Settings > Subscription & account, without signing out.",
          es: "¿Con la sesión iniciada pero sin contraseña? Envíate un enlace en Ajustes > Suscripción y cuenta, sin cerrar sesión.",
        },
      },
    ],
  },
  {
    // 07-12-2026 (Faisal): "they get their 1st month free, you get 2 weeks free
    // for every salon that joins using your referral link". Wie zich met een
    // uitnodigingslink aanmeldt, krijgt nu 30 dagen proef (eerste betaling pas
    // na een maand) in plaats van 14 dagen + 14 dagen tegoed.
    id: "2026-12-07a",
    date: "2026-12-07",
    title: { nl: "Uitnodigen levert meer op", en: "Inviting a salon pays off more", es: "Invitar a un salón vale más" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Nodig een salon uit: wie zich aanmeldt met jouw link, krijgt nu haar 1e maand gratis en betaalt pas na een maand. Jij krijgt nog steeds 2 weken gratis voor elke salon, na hun eerste betaling.",
          en: "Invite a salon: a salon that signs up with your link now gets its 1st month free and only pays after a month. You still get 2 weeks free for every salon, after their first payment.",
          es: "Recomienda un salón: quien se registre con tu enlace ahora tiene su primer mes gratis y no paga hasta pasado un mes. Tú sigues recibiendo 2 semanas gratis por cada salón, después de su primer pago.",
        },
      },
    ],
  },
  {
    // 06-12-2026 (Tammy Taylor Bonaire): "de eigenaar stelt de uren in; teamleden
    // vullen niet zelf hun factuurnummer in". Nieuwe schakelaar Eigen werktijden
    // instellen; Facturen versturen uit geldt nu ook op de server.
    id: "2026-12-06s",
    date: "2026-12-06",
    title: { nl: "Wie stelt de werktijden in", en: "Who sets working hours", es: "Quién fija el horario" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Kies of je team zelf de werktijden instelt. Zet in Instellingen > Team de schakelaar Eigen werktijden instellen uit, dan stel jij ze in: werktijden via Bewerk bij het teamlid, extra werkdagen bij Planning & boekingen > Uitzonderingsdagen (Voor wie?). Je team ziet het zodra ze de app opnieuw openen.",
          en: "Choose whether your team sets their own working hours. Turn off Set their own working hours under Settings > Team, and you set them: hours via Edit on the team member, extra workdays under Schedule & bookings > Exception days (Who?). Your team sees it the next time they open the app.",
          es: "Elige si tu equipo fija su propio horario. Desactiva Fijar su propio horario en Ajustes > Equipo y lo fijas tú: el horario en Editar del miembro, los días extra en Horario y reservas > Días de excepción (¿Quién?). Tu equipo lo verá la próxima vez que abra la app.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Staat Facturen versturen uit, dan kan je team ook geen eigen factuurgegevens, voorvoegsel of factuurnummer meer invullen. Alle facturen gaan via jou.",
          en: "With Send invoices off, your team can no longer fill in their own invoice details, prefix or invoice number either. All invoices go through you.",
          es: "Con Enviar facturas desactivado, tu equipo tampoco puede rellenar sus propios datos de facturación, prefijo o número de factura. Todas las facturas pasan por ti.",
        },
      },
      {
        kind: "improved", audience: ["staff"],
        text: {
          nl: "Je salon kan nu kiezen wie je werktijden instelt. Doet de salon het, dan zie je ze onder Instellingen > Werktijden, maar wijzig je ze niet zelf; dat geldt dan ook voor je pauze.",
          en: "Your salon can now choose who sets your working hours. If the salon does, you see them under Settings > Hours, but you don't change them yourself; the same goes for your break.",
          es: "Tu salón ahora puede elegir quién fija tu horario. Si lo hace el salón, lo ves en Ajustes > Horario, pero no lo cambias tú; lo mismo vale para tu pausa.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Het icoon voor wenkbrauwen heeft nu een gevulde wenkbrauw.",
          en: "The brows icon now has a filled-in brow.",
          es: "El icono de cejas ahora tiene una ceja rellena.",
        },
      },
    ],
  },
  {
    // 06-12-2026: vier dienst-iconen opnieuw getekend naar voorbeelden (eigen
    // tekeningen): kam, krulsnor, scheermes + kwast, lippenstift.
    id: "2026-12-06r",
    date: "2026-12-06",
    title: { nl: "Nieuwe iconen voor diensten", en: "New service icons", es: "Nuevos iconos de servicios" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Vier dienst-iconen zijn opnieuw getekend: Styling (een kam), Baard (een krulsnor), Scheren (scheermes en kwast) en Make-up (een lippenstift). Je kiest een icoon bij een dienst onder Foto/icoon; het staat ook op je boekingspagina zolang de dienst geen foto heeft.",
          en: "Four service icons have been redrawn: Styling (a comb), Beard (a handlebar moustache), Shave (razor and brush) and Make-up (a lipstick). You pick an icon for a service under Photo/icon; it also shows on your booking page as long as the service has no photo.",
          es: "Se han redibujado cuatro iconos de servicios: Peinado (un peine), Barba (un bigote), Afeitado (maquinilla y brocha) y Maquillaje (un pintalabios). Eliges un icono para un servicio en Foto/icono; también aparece en tu página de reservas mientras el servicio no tenga foto.",
        },
      },
    ],
  },
  {
    // 06-12-2026: de meldingen aan de salon (nieuwe boeking, annulering door de
    // klant, wachtlijst, vervallen reservering) hadden nog de oude opmaak.
    id: "2026-12-06q",
    date: "2026-12-06",
    title: { nl: "Meldingen aan de salon in de nieuwe stijl", en: "Salon notifications in the new style", es: "Avisos al salón con el nuevo estilo" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "De mails die jij en je team krijgen bij een nieuwe boeking of reservering, een annulering door een klant, een aanmelding op de wachtlijst en een vervallen reservering hebben nu dezelfde opmaak als de mails aan je klanten: icoontjes in je salonkleur, de klant bovenaan en datum en tijd samen. Ook deze mails passen zich aan als je telefoon in donkere modus staat.",
          en: "The emails you and your team get for a new booking or reservation, a cancellation by a client, a waitlist request and an expired reservation now look like the emails to your clients: icons in your salon colour, the client at the top and date and time together. These emails also adapt when your phone is in dark mode.",
          es: "Los correos que tú y tu equipo reciben por una reserva nueva, una cancelación de un cliente, una solicitud de lista de espera y una reserva caducada ahora tienen el mismo diseño que los correos a tus clientes: iconos en el color de tu salón, el cliente arriba y la fecha y la hora juntas. También se adaptan cuando tu teléfono está en modo oscuro.",
        },
      },
      {
        kind: "improved", audience: ["staff"],
        text: {
          nl: "De mails die je van de salon krijgt bij een nieuwe boeking of reservering, een annulering door een klant, een aanmelding op de wachtlijst en een vervallen reservering hebben een nieuwe opmaak: icoontjes in de salonkleur, de klant bovenaan en datum en tijd samen.",
          en: "The emails you get from the salon for a new booking or reservation, a cancellation by a client, a waitlist request and an expired reservation have a new look: icons in the salon colour, the client at the top and date and time together.",
          es: "Los correos que recibes del salón por una reserva nueva, una cancelación de un cliente, una solicitud de lista de espera y una reserva caducada tienen un nuevo diseño: iconos en el color del salón, el cliente arriba y la fecha y la hora juntas.",
        },
      },
    ],
  },
  {
    // 06-12-2026 (Tammy Taylor Bonaire): "ze hebben niet dezelfde pauzes". Pauze
    // per teamlid per werkdag (staffBreak.jsx); boekingspagina, book-appointment
    // en reschedule-appointment houden er rekening mee.
    id: "2026-12-06p",
    date: "2026-12-06",
    title: { nl: "Eigen pauze per teamlid", en: "Own break per team member", es: "Pausa propia por miembro del equipo" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Elk teamlid kan nu per werkdag een eigen pauze krijgen: Instellingen > Team > Bewerk, knop Pauze achter de tijden. Klanten kunnen haar in die tijd niet boeken, en in de weekweergave van haar agenda staat de pauze grijs.",
          en: "Each team member can now get her own break per working day: Settings > Team > Edit, the Break button next to the times. Clients can't book her during it, and her break shows in grey in the week view of the calendar.",
          es: "Cada miembro del equipo puede tener ahora su propia pausa por día laborable: Ajustes > Equipo > Editar, botón Pausa junto al horario. Los clientes no pueden reservarla en ese tiempo, y su pausa aparece en gris en la vista semanal de la agenda.",
        },
      },
      {
        kind: "new", audience: ["staff"],
        text: {
          nl: "Je kunt nu per werkdag een eigen pauze zetten in Instellingen > Werktijden (+ Pauze). Klanten kunnen je in die tijd niet boeken.",
          en: "You can now set your own break per working day in Settings > Hours (+ Break). Clients can't book you during it.",
          es: "Ahora puedes poner tu propia pausa por día laborable en Ajustes > Horario (+ Pausa). Los clientes no pueden reservarte en ese tiempo.",
        },
      },
    ],
  },
  {
    // 06-12-2026 (Tammy Taylor Bonaire): de klantenimport uit SARA nam geen
    // telefoonnummers mee (kolom "MobielNummer" niet herkend). Kolommen nu in
    // elke schrijfwijze; opnieuw importeren vult aan, nooit dubbel.
    id: "2026-12-06n",
    date: "2026-12-06",
    title: { nl: "Klanten importeren: nummers en geen dubbelen", en: "Client import: numbers, no duplicates", es: "Importar clientes: números y sin duplicados" },
    items: [
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Klanten importeren herkent kolommen nu ook als ze anders geschreven zijn, zoals MobielNummer, Phone_number of TelNr. Eerder kwamen telefoonnummers en verjaardagen zo soms niet mee, zonder melding.",
          en: "Client import now recognises columns written differently too, like MobielNummer, Phone_number or TelNr. Before, phone numbers and birthdays sometimes didn't come along, without a warning.",
          es: "Importar clientes ahora reconoce columnas escritas de otra forma, como MobielNummer, Phone_number o TelNr. Antes, los teléfonos y cumpleaños a veces no se importaban, sin aviso.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Hetzelfde bestand nog een keer importeren geeft geen dubbele klanten. Klanten die er al staan krijgen alleen een ontbrekend telefoonnummer of verjaardag erbij; notities en wat je zelf hebt aangepast blijven staan. Vooraf zie je welke kolommen we gebruiken en hoeveel klanten nieuw zijn of worden aangevuld.",
          en: "Importing the same file again doesn't create duplicate clients. Clients already in your list only get a missing phone number or birthday added; notes and anything you changed stay as they are. Beforehand you see which columns we use and how many clients are new or get filled in.",
          es: "Importar el mismo archivo otra vez no crea clientes duplicados. Los clientes que ya están solo reciben el teléfono o cumpleaños que falta; las notas y lo que tú cambiaste se quedan igual. Antes ves qué columnas usamos y cuántos clientes son nuevos o se completan.",
        },
      },
    ],
  },
  {
    // 06-12-2026 (TT Bonaire): bij een teamlid stonden alle diensten door
    // elkaar; nu per hoofdcategorie en categorie, zoals de dienstenlijst.
    id: "2026-12-06l",
    date: "2026-12-06",
    title: { nl: "Diensten per categorie bij je team", en: "Team services by category", es: "Servicios del equipo por categoría" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Bij een teamlid (Instellingen > Team > Bewerken) staan de diensten nu per hoofdcategorie en categorie, net als in je dienstenlijst. Met Alle of Geen zet je een hele categorie in één tik aan of uit. Ook als je een nieuw teamlid toevoegt.",
          en: "On a team member (Settings > Team > Edit) the services are now grouped by main category and category, just like your service list. All or None turns a whole category on or off in one tap. Also when you add a new team member.",
          es: "En un miembro del equipo (Ajustes > Equipo > Editar) los servicios ahora aparecen por categoría principal y categoría, igual que en tu lista de servicios. Con Todos o Ninguno activas o desactivas una categoría entera de un toque. También al añadir un miembro nuevo.",
        },
      },
    ],
  },
  {
    // 06-12-2026 (TT Bonaire): saloncomputer aangezet, maar het team kon nog
    // bij het dashboard. Slot gaat er nu vanzelf weer op.
    id: "2026-12-06k",
    date: "2026-12-06",
    title: { nl: "Saloncomputer gaat vanzelf op slot", en: "Salon computer locks by itself", es: "El ordenador del salón se bloquea solo" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "De saloncomputer staat nu meteen op slot als je hem aanzet. Na je pincode gaat het slot er weer op zodra je een scherm zonder slotje opent (zoals de agenda), na 2 minuten zonder gebruik en als het scherm uitgaat of je naar een andere app gaat. Zo blijft hij niet open staan als je vergeet te vergrendelen.",
          en: "The salon computer is now locked as soon as you turn it on. After your PIN it locks again as soon as you open a screen without the lock (like the calendar), after 2 minutes without use, and when the screen turns off or you switch apps. So it doesn't stay open if you forget to lock it.",
          es: "El ordenador del salón ahora queda bloqueado en cuanto lo activas. Tras tu PIN se vuelve a bloquear en cuanto abres una pantalla sin candado (como el calendario), tras 2 minutos sin uso y cuando se apaga la pantalla o cambias de app. Así no se queda abierto si olvidas bloquearlo.",
        },
      },
    ],
  },
  {
    // 06-12-2026: "Wijzigingen opslaan?" nu ook in de medewerkers-app
    // (Instellingen > Werktijden en Facturatie), zoals bij de eigenaar.
    id: "2026-12-06j",
    date: "2026-12-06",
    title: { nl: "Niets kwijt in je instellingen", en: "Nothing lost in your settings", es: "No pierdes nada en tus ajustes" },
    items: [
      {
        kind: "improved", audience: ["staff"],
        text: {
          nl: "Pas je iets aan bij Werktijden of Facturatie en ga je weg zonder op te slaan, dan vraagt Vellu nu eerst of je je wijzigingen wilt opslaan.",
          en: "If you change something under Hours or Invoicing and leave without saving, Vellu now asks first whether you want to save your changes.",
          es: "Si cambias algo en Horario o Facturación y sales sin guardar, Vellu ahora te pregunta primero si quieres guardar los cambios.",
        },
      },
    ],
  },
  {
    // 06-12-2026 (Tammy Taylor Bonaire): één computer in de salon voor het hele
    // team, ingelogd als eigenaar. Saloncomputer per apparaat: opent op de
    // agenda, geen omzet, Dashboard/Analytics/Facturen/Instellingen achter een
    // pincode.
    id: "2026-12-06f",
    date: "2026-12-06",
    title: { nl: "Saloncomputer voor je team", en: "Salon computer for your team", es: "Ordenador del salón para tu equipo" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Werkt je team op één computer of iPad in de salon, ingelogd met jouw account? Zet op die computer Saloncomputer aan bij Instellingen > Team. De app opent dan op de agenda, omzet en rapporten zijn weg, en Dashboard, Analytics, Facturen en Instellingen vragen jouw pincode. Op je eigen telefoon zie je alles gewoon.",
          en: "Does your team work on one computer or iPad in the salon, logged in with your account? Turn on Salon computer under Settings > Team on that computer. The app then opens on the calendar, revenue and reports are hidden, and Dashboard, Analytics, Invoices and Settings ask for your PIN. Your own phone still shows everything.",
          es: "¿Tu equipo trabaja en un solo ordenador o iPad del salón, con tu cuenta? Activa Ordenador del salón en Ajustes > Equipo en ese ordenador. La app se abre en el calendario, los ingresos y los informes desaparecen, y Panel, Estadísticas, Facturas y Ajustes piden tu PIN. En tu propio teléfono lo sigues viendo todo.",
        },
      },
    ],
  },
  {
    // 06-12-2026: wie in Instellingen iets wijzigt en weggaat zonder Opslaan
    // krijgt de vraag "Wijzigingen opslaan?" (Opslaan / Niet opslaan / Verder
    // aanpassen), met de tabbladen waarin iets is gewijzigd.
    id: "2026-12-06d",
    date: "2026-12-06",
    title: { nl: "Nooit meer vergeten op te slaan", en: "Never forget to save again", es: "No vuelvas a olvidar guardar" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Iets gewijzigd in Instellingen en weggeklikt zonder Opslaan? Vellu vraagt nu eerst of je het wilt opslaan en laat zien in welk tabblad je iets hebt gewijzigd. Per ongeluk iets veranderd? Kies Niet opslaan.",
          en: "Changed something in Settings and leaving without saving? Vellu now asks whether to save it first and shows which tab you changed something in. Changed something by accident? Choose Don't save.",
          es: "¿Cambiaste algo en Ajustes y sales sin guardar? Vellu ahora te pregunta primero si quieres guardarlo y te muestra en qué pestaña cambiaste algo. ¿Lo cambiaste sin querer? Elige No guardar.",
        },
      },
    ],
  },
  {
    // 06-12-2026 (TTNB): in de agenda van een teamlid op de telefoon stond geen
    // knop voor een nieuwe afspraak, alleen op het dashboard. En de eigenaar
    // kan nu zelf kiezen of het team eigen tijd mag blokkeren.
    id: "2026-12-06b",
    date: "2026-12-06",
    title: { nl: "Afspraak vanuit de agenda, blokkeren regelen", en: "Appointments from the calendar, control blocking", es: "Citas desde la agenda, controla los bloqueos" },
    items: [
      {
        kind: "improved", audience: ["staff"],
        text: {
          nl: "Op je telefoon staat in de Agenda nu een knop Afspraak. Je maakt een afspraak op de dag die je bekijkt, zonder eerst naar het dashboard te gaan.",
          en: "On your phone, the Calendar now has an Appointment button. You add an appointment on the day you're looking at, without going back to the dashboard.",
          es: "En tu teléfono, el Calendario ahora tiene un botón Cita. Agregas una cita en el día que estás viendo, sin volver al panel.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Kies of je team zelf tijd mag blokkeren. Zet in Instellingen > Team de schakelaar Zelf tijd blokkeren uit, dan blokkeer jij voor hen: tik op Blokkeer in je agenda en kies het teamlid bij Voor wie?",
          en: "Choose whether your team can block their own time. Turn off Block their own time under Settings > Team, and you block for them: tap Block in your calendar and pick the team member under Who?",
          es: "Elige si tu equipo puede bloquear su propio tiempo. Desactiva Bloquear su propio tiempo en Ajustes > Equipo y tú bloqueas por ellos: toca Bloquear en tu agenda y elige al miembro en ¿Quién?",
        },
      },
    ],
  },
  {
    // 05-12-2026: "Facturen versturen" aan + "Omzet & prijzen" uit deed niets
    // (Tammy Taylor Bonaire): de medewerkersapp toonde "Facturen verstuurt de
    // salon". Nu verstuurt het teamlid de factuur en zet send-emails de
    // bedragen erop; in de app ziet zij ze niet.
    id: "2026-12-06a",
    date: "2026-12-06",
    title: { nl: "Facturen versturen met omzet verborgen", en: "Send invoices with revenue hidden", es: "Enviar facturas con los ingresos ocultos" },
    items: [
      {
        kind: "fix", audience: ["staff"],
        text: {
          nl: "Mag je facturen versturen maar zie je geen omzet en prijzen? Dan kun je de factuur nu gewoon versturen onder Facturen. Vellu zet de bedragen erop; in de app zie je ze niet.",
          en: "Allowed to send invoices but revenue and prices are hidden for you? You can now send the invoice under Invoices. Vellu fills in the amounts; you won't see them in the app.",
          es: "¿Puedes enviar facturas pero no ves ingresos ni precios? Ahora puedes enviar la factura en Facturas. Vellu añade los importes; no los verás en la app.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Staat \"Facturen versturen\" aan en \"Omzet & prijzen\" uit voor je team? Dan kan je team de factuur nu echt versturen, zonder de bedragen in de app te zien. Vellu zet ze erop.",
          en: "Is \"Send invoices\" on and \"Revenue & prices\" off for your team? Your team can now actually send the invoice, without seeing the amounts in the app. Vellu fills them in.",
          es: "¿Tienes \"Enviar facturas\" activado e \"Ingresos y precios\" desactivado para tu equipo? Ahora tu equipo puede enviar la factura de verdad, sin ver los importes en la app. Vellu los añade.",
        },
      },
    ],
  },
  {
    // 05-12-2026: dienstfoto's zelf bijsnijden (verzoek: "salons can crop the
    // pictures to their liking"). Vervangt "tik op het belangrijkste deel";
    // de uitsnede geldt in elk vierkant en in de grote foto.
    id: "2026-12-05d",
    date: "2026-12-05",
    title: { nl: "Dienstfoto's bijsnijden", en: "Crop service photos", es: "Recortar fotos de servicios" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Snijd je dienstfoto's zelf bij. Ga naar Instellingen > Diensten, klap een dienst uit, open Foto/icoon en tik op de foto. Sleep en zoom tot het goed staat. Klanten zien precies die uitsnede op je boekingspagina, ook in de grote foto.",
          en: "Crop your service photos yourself. Go to Settings > Services, open a service, go to Photo/icon and tap the photo. Drag and zoom until it looks right. Clients see exactly that crop on your booking page, including the large photo.",
          es: "Recorta tú misma las fotos de tus servicios. Ve a Ajustes > Servicios, abre un servicio, entra en Foto/icono y toca la foto. Arrastra y amplía hasta que quede bien. Tus clientes ven exactamente ese recorte en tu página de reservas, también en la foto grande.",
        },
      },
    ],
  },
  {
    // 05-12-2026: hoofdcategorieën (verzoek van een salon met veel diensten:
    // "Face, Nails, Pedicures, hair removal"). Optioneel; zonder blijft alles gelijk.
    id: "2026-12-05b",
    date: "2026-12-05",
    title: { nl: "Hoofdcategorieën", en: "Main categories", es: "Categorías principales" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Veel categorieën? Groepeer ze in hoofdcategorieën, zoals Face, Nails of Hair removal. Ga naar Instellingen > Diensten en tik op \"+ Hoofdcategorie\". Klanten kiezen op je boekingspagina eerst de hoofdcategorie en daarna de categorie.",
          en: "Lots of categories? Group them into main categories, like Face, Nails or Hair removal. Go to Settings > Services and tap \"+ Main category\". On your booking page, clients pick the main category first, then the category.",
          es: "¿Muchas categorías? Agrúpalas en categorías principales, como Rostro, Uñas o Depilación. Ve a Ajustes > Servicios y toca \"+ Categoría principal\". En tu página de reservas, los clientes eligen primero la categoría principal y luego la categoría.",
        },
      },
    ],
  },
  {
    // 03-12-2026: één reviewmail per bezoekdag (verzoek van een teamsalon):
    // losse afspraken van één klant op één dag = één mail, één review met
    // sterren voor iedereen; oude reviews tellen mee voor die teamleden.
    id: "2026-12-03c",
    date: "2026-12-03",
    title: { nl: "Eén review per bezoek", en: "One review per visit", es: "Una reseña por visita" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Komt een klant op één dag bij twee teamleden (twee losse afspraken)? Dan krijgt de klant nu één reviewmail en geeft in één review sterren aan allebei. Oudere reviews van zo'n dag tellen nu ook mee voor het andere teamlid.",
          en: "Does a client see two team members on the same day (two separate appointments)? The client now gets one review email and rates both in one review. Older reviews from such a day now also count for the other team member.",
          es: "¿Un cliente visita a dos miembros del equipo el mismo día (dos citas separadas)? Ahora recibe un solo correo de reseña y valora a ambos en una sola reseña. Las reseñas anteriores de un día así ahora también cuentan para el otro miembro.",
        },
      },
    ],
  },
  {
    // 03-12-2026: late annulering + mail over de vergoeding (verzoek van een
    // salon): zelfde percentage als de no-show-vergoeding; Vellu int niets.
    id: "2026-12-03b",
    date: "2026-12-03",
    title: { nl: "Vergoeding bij late annulering", en: "Late cancellation fee", es: "Cargo por cancelación tardía" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Heb je een no-show-vergoeding? Zet in Instellingen \"Ook bij late annulering\" aan. Zegt een klant binnen je annuleringstermijn af, dan vink je bij Annuleer \"Late annulering\" aan en komt hetzelfde percentage op de afspraakkaart. Klanten zien het bij het boeken.",
          en: "Do you use a no-show fee? In Settings, turn on \"Also for late cancellations\". When a client cancels within your cancellation period, tick \"Late cancellation\" when you cancel and the same percentage appears on the appointment card. Clients see it when booking.",
          es: "¿Usas una tarifa por ausencia? En Ajustes, activa \"También en cancelaciones tardías\". Si un cliente cancela dentro de tu plazo de cancelación, marca \"Cancelación tardía\" al cancelar y el mismo porcentaje aparece en la tarjeta de la cita. Los clientes lo ven al reservar.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Nieuw, ook in Instellingen: \"Mail de klant over de vergoeding\". Bij een no-show of late annulering krijgt de klant dan meteen een mail met het bedrag en je betaallink of IBAN. Vellu int niets zelf.",
          en: "Also new in Settings: \"Email the client about the fee\". After a no-show or late cancellation the client immediately gets an email with the amount and your payment link or IBAN. Vellu does not collect anything itself.",
          es: "También nuevo en Ajustes: \"Enviar al cliente un correo sobre el cargo\". Tras una ausencia o cancelación tardía, el cliente recibe enseguida un correo con el importe y tu enlace de pago o IBAN. Vellu no cobra nada por sí mismo.",
        },
      },
      {
        kind: "new", audience: ["staff"],
        text: {
          nl: "Zeg je een afspraak af binnen de annuleringstermijn van de salon? Dan kun je hem als late annulering markeren.",
          en: "Cancelling an appointment within the salon's cancellation period? You can now mark it as a late cancellation.",
          es: "¿Cancelas una cita dentro del plazo de cancelación del salón? Ahora puedes marcarla como cancelación tardía.",
        },
      },
    ],
  },
  {
    // 02-12-2026: reviews per medewerker (verzoek van een teamsalon): sterren
    // per teamlid, salongetal = gemiddelde; medewerker ziet haar eigen reviews.
    id: "2026-12-02b",
    date: "2026-12-02",
    title: { nl: "Reviews per teamlid", en: "Reviews per team member", es: "Reseñas por miembro del equipo" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Heb je 2 of meer teamleden? Klanten geven nu elk teamlid apart sterren. De beoordeling per teamlid staat op je boekingspagina, op je dashboard (kies een teamlid) en in Analytics. Uitzetten voor je boekingspagina: Instellingen → Team → Toon beoordeling per teamlid.",
          en: "Do you have 2 or more team members? Clients now give each team member their own stars. The rating per team member shows on your booking page, on your dashboard (pick a team member) and in Analytics. To turn it off for your booking page: Settings → Team → Show each team member's rating.",
          es: "¿Tienes 2 o más miembros en tu equipo? Ahora los clientes dan estrellas a cada miembro por separado. La valoración de cada miembro aparece en tu página de reservas, en tu panel (elige un miembro) y en Estadísticas. Para quitarla de tu página de reservas: Ajustes → Equipo → Mostrar la valoración de cada miembro.",
        },
      },
      {
        kind: "new", audience: ["staff"],
        text: {
          nl: "Je ziet je eigen beoordelingen nu op je dashboard. Anonieme reviews blijven anoniem.",
          en: "You can now see your own ratings on your dashboard. Anonymous reviews stay anonymous.",
          es: "Ahora ves tus propias valoraciones en tu panel. Las reseñas anónimas siguen siendo anónimas.",
        },
      },
    ],
  },
  {
    // 02-12-2026: eerdere blokkades in één keer verwijderen + schakelaar om
    // voorbije blokkades elke nacht vanzelf te laten verwijderen (TTNB moest
    // er 85 één voor één weghalen).
    id: "2026-12-02a",
    date: "2026-12-02",
    title: { nl: "Eerdere blokkades in één keer weg", en: "Clear earlier blocks in one go", es: "Elimina los bloqueos anteriores de una vez" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Je hoeft eerdere blokkades niet meer één voor één weg te halen. Tik bij Instellingen → Planning & boekingen op Toon eerdere blokkades en daarna op Verwijder alle eerdere blokkades. Bij de uitzonderingsdagen kan hetzelfde.",
          en: "You no longer have to remove earlier blocks one by one. In Settings → Schedule & bookings, tap Show earlier blocks and then Delete all earlier blocks. You can do the same for exception days.",
          es: "Ya no tienes que eliminar los bloqueos anteriores uno por uno. En Ajustes → Horario y reservas, toca Mostrar bloqueos anteriores y luego Eliminar todos los bloqueos anteriores. Con los días excepcionales puedes hacer lo mismo.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Liever helemaal niet meer naar omkijken? Zet daar Voorbije blokkades automatisch verwijderen aan. Dan gaan blokkades die voorbij zijn elke nacht vanzelf weg, ook uit de agenda. Wekelijkse blokkades en blokkades van één behandeling blijven staan. Hij staat uit tot je hem zelf aanzet.",
          en: "Rather not think about it at all? Turn on Delete past blocks automatically there. Blocks that are over are then removed every night, also from the calendar. Weekly blocks and blocks for a single treatment stay. It stays off until you turn it on.",
          es: "¿Prefieres olvidarte del tema? Activa ahí Eliminar automáticamente los bloqueos pasados. Así, cada noche se eliminan solos los bloqueos que ya pasaron, también de la agenda. Los bloqueos semanales y los de un solo tratamiento se quedan. Está desactivado hasta que lo actives.",
        },
      },
    ],
  },
  {
    // 01-12-2026: tweede herinnering met een eigen aantal uren (salonverzoek:
    // bijvoorbeeld 3 uur van tevoren).
    id: "2026-12-01f",
    date: "2026-12-01",
    title: { nl: "Tweede herinnering: kies zelf het aantal uren", en: "Second reminder: choose your own hours", es: "Segundo recordatorio: elige tú las horas" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Bij de tweede herinnering staat nu ook Anders. Daar vul je zelf in hoeveel uur van tevoren je klant hem krijgt, bijvoorbeeld 3 uur, zolang het korter is dan de eerste herinnering. Je vindt het bij Instellingen → Planning & boekingen → Herinnering timing.",
          en: "The second reminder now also has Custom. Fill in how many hours ahead your client gets it, for example 3 hours, as long as it's shorter than the first reminder. Find it in Settings → Schedule & bookings → Reminder timing.",
          es: "El segundo recordatorio ahora también tiene Otro. Escribe cuántas horas antes lo recibe tu cliente, por ejemplo 3 horas, siempre que sea menos que el primer recordatorio. Lo encuentras en Ajustes → Horario y reservas → Momento del recordatorio.",
        },
      },
    ],
  },
  {
    // 01-12-2026: voorbije blokkades en uitzonderingsdagen in Instellingen
    // achter een knop (de lijst werd bij TTNB eindeloos lang).
    id: "2026-12-01e",
    date: "2026-12-01",
    title: { nl: "Kortere lijst met blokkades", en: "A shorter list of blocks", es: "Una lista de bloqueos más corta" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Blokkades en uitzonderingsdagen die al voorbij zijn, staan in Instellingen → Planning & boekingen niet meer tussen de komende. Je ziet ze terug met de knop Toon eerdere blokkades. In de agenda blijven ze gewoon staan.",
          en: "Blocks and exception days that have already passed no longer sit between the upcoming ones in Settings → Schedule & bookings. You can still see them with the Show earlier blocks button. They stay in the calendar as before.",
          es: "Los bloqueos y días excepcionales que ya pasaron ya no aparecen entre los próximos en Ajustes → Horario y reservas. Puedes verlos con el botón Mostrar bloqueos anteriores. En la agenda siguen apareciendo como siempre.",
        },
      },
    ],
  },
  {
    // 01-12-2026: tweede herinnering (Beauty by Eydy: 24 uur van tevoren en nog
    // een op de dag zelf).
    id: "2026-12-01d",
    date: "2026-12-01",
    title: { nl: "Een tweede herinnering voor je klanten", en: "A second reminder for your clients", es: "Un segundo recordatorio para tus clientes" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Naast de herinnering van bijvoorbeeld 24 uur van tevoren kun je nu een tweede kiezen, zoals 2 of 4 uur van tevoren, zodat je klant ook op de dag zelf nog een seintje krijgt. Je vindt het bij Instellingen → Planning & boekingen → Herinnering timing.",
          en: "Next to the reminder of, say, 24 hours ahead, you can now choose a second one, like 2 or 4 hours ahead, so your client gets a nudge on the day itself too. Find it in Settings → Schedule & bookings → Reminder timing.",
          es: "Además del recordatorio de, por ejemplo, 24 horas antes, ahora puedes elegir un segundo, como 2 o 4 horas antes, para que tu cliente reciba un aviso también el mismo día. Lo encuentras en Ajustes → Horario y reservas → Momento del recordatorio.",
        },
      },
    ],
  },
  {
    // 01-12-2026: agendaknoppen in de herinneringsmail (send-reminders gaf de
    // annuleerlink niet mee) en in de prijswijzigingsmail uit de
    // medewerkers-app; uitleg onder Herinnering timing rechtgezet.
    id: "2026-12-01c",
    date: "2026-12-01",
    title: { nl: "Agendaknoppen ook in de herinnering", en: "Calendar buttons in the reminder too", es: "Botones de calendario también en el recordatorio" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "De herinneringsmail aan je klant heeft nu ook de knoppen Google Agenda en Apple / Outlook, net als de bevestiging.",
          en: "The reminder email to your client now also has the Google Calendar and Apple / Outlook buttons, just like the confirmation.",
          es: "El correo de recordatorio a tu cliente ahora también tiene los botones Google Calendar y Apple / Outlook, igual que la confirmación.",
        },
      },
      {
        kind: "fix", audience: ["staff"],
        text: {
          nl: "Pas je een prijs aan, dan staan in de mail aan de klant nu ook de agendaknoppen.",
          en: "When you change a price, the email to your client now has the calendar buttons too.",
          es: "Cuando cambias un precio, el correo a tu cliente ahora también tiene los botones de calendario.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "De uitleg onder Herinnering timing klopt nu: de herinnering gaat tot een uur vóór het moment dat je kiest de deur uit.",
          en: "The explanation under Reminder timing is now correct: the reminder goes out up to an hour before the moment you choose.",
          es: "La explicación en Momento del recordatorio ahora es correcta: el recordatorio sale hasta una hora antes del momento que eliges.",
        },
      },
    ],
  },
  {
    // 30-11-2026: factuur bekijken, bedrag corrigeren en opnieuw versturen
    // (TTNB: "if I put the wrong amount I need to be able to change it and send
    // the invoice again" + een knop om de factuur te bekijken).
    id: "2026-12-01b",
    date: "2026-12-01",
    title: { nl: "Factuur bekijken, aanpassen en opnieuw sturen", en: "View, correct and resend invoices", es: "Ver, corregir y reenviar facturas" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Bij een afgeronde afspraak staat nu Bekijk: je ziet de factuur precies zoals de klant hem krijgt, zonder dat er iets wordt verstuurd.",
          en: "A completed appointment now has View: you see the invoice exactly as the client gets it, without sending anything.",
          es: "Una cita completada ahora tiene Ver: ves la factura exactamente como la recibe el cliente, sin enviar nada.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Verkeerd bedrag? Tik in Facturen op een factuur en kies Bedrag aanpassen (of gebruik Bewerk op de afspraak). Was het al betaald, dan kies je of het een tikfout was (de klant betaalde het juiste bedrag) of dat er echt nog iets open staat of terug moet. Daarna stuur je een gecorrigeerde factuur met hetzelfde nummer.",
          en: "Wrong amount? In Invoices, tap an invoice and choose Change amount (or use Edit on the appointment). If it was already paid, you choose whether it was a typo (the client paid the right amount) or whether something is really still due or to be refunded. Then send a corrected invoice with the same number.",
          es: "¿Importe equivocado? En Facturas, toca una factura y elige Cambiar importe (o usa Editar en la cita). Si ya estaba pagada, eliges si fue un error al escribir (el cliente pagó el importe correcto) o si de verdad queda algo pendiente o por devolver. Después envías una factura corregida con el mismo número.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Een verstuurde factuur kun je opnieuw versturen, met hetzelfde nummer: met Opnieuw op de afspraak, of in Facturen.",
          en: "You can send an invoice again with the same number: with Resend on the appointment, or in Invoices.",
          es: "Puedes reenviar una factura con el mismo número: con Reenviar en la cita, o en Facturas.",
        },
      },
    ],
  },
  {
    // 30-11-2026 (avond): hetzelfde weekrooster in de medewerkers-app, en
    // pijltjes boven de week voor een smal computervenster (Faisal: "there is
    // nothing for someone to swipe left and right on a computer").
    id: "2026-11-30h",
    date: "2026-11-30",
    title: { nl: "Het nieuwe weekoverzicht, ook voor je team", en: "The new week view, for your team too", es: "La nueva vista semanal, también para tu equipo" },
    items: [
      {
        kind: "improved", audience: ["staff"],
        text: {
          nl: "De week in je Agenda ziet er nu uit als zeven dagagenda's naast elkaar: elke afspraak en elke geblokkeerde tijd staat op z'n eigen tijd, zonder \"+3\". Bij een gedeelde boeking zie je je eigen deel op je eigen tijd. Tik op een afspraak en je springt naar de kaart eronder.",
          en: "The week in your Calendar now looks like seven day agendas side by side: every appointment and every blocked time sits at its own time, with no \"+3\". In a shared booking you see your own part at your own time. Tap an appointment to jump to its card below.",
          es: "La semana en tu Agenda ahora se ve como siete agendas diarias una al lado de otra: cada cita y cada horario bloqueado está en su propia hora, sin \"+3\". En una reserva compartida ves tu parte a tu hora. Toca una cita para ir a su tarjeta abajo.",
        },
      },
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Past de week niet in je scherm (telefoon of een smal venster op de computer)? Met de pijltjes boven de week blader je door de dagen.",
          en: "Week doesn't fit your screen (a phone or a narrow window on your computer)? Use the arrows above the week to move through the days.",
          es: "¿La semana no cabe en tu pantalla (móvil o una ventana estrecha en el ordenador)? Usa las flechas encima de la semana para pasar los días.",
        },
      },
    ],
  },
  {
    // 30-11-2026 (avond): diensten per teamlid op de boekingspagina aan/uit
    // (TTNB: "some people dont find it pretty").
    id: "2026-11-30g",
    date: "2026-11-30",
    title: { nl: "Diensten per teamlid tonen of verbergen", en: "Show or hide each team member's services", es: "Mostrar u ocultar los servicios de cada miembro" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Op je boekingspagina staan onder elk teamlid de behandelingen die zij doet. Liever een rustiger teamoverzicht? Zet het uit bij Instellingen → Team → Toon diensten per teamlid. Boeken werkt hetzelfde.",
          en: "Your booking page lists the treatments each team member does. Prefer a cleaner team section? Turn it off in Settings → Team → Show each team member's services. Booking works the same.",
          es: "Tu página de reservas muestra los tratamientos que hace cada miembro del equipo. ¿Prefieres una sección de equipo más limpia? Desactívalo en Ajustes → Equipo → Mostrar los servicios de cada miembro. Reservar funciona igual.",
        },
      },
    ],
  },
  {
    // 30-11-2026 (avond, later): agendabalk op de telefoon in drie vaste rijen
    // (TTNB: weergaven op één rij, blokkeerknoppen naast elkaar, periode centraal).
    id: "2026-11-30f",
    date: "2026-11-30",
    title: { nl: "Een rustigere agendabalk op je telefoon", en: "A tidier calendar bar on your phone", es: "Una barra de agenda más ordenada en tu móvil" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Bovenaan je Agenda staan Dag, Week, Maand en Jaar nu op één rij, Blokkeer tijd en Blokkeer behandeling naast elkaar, en de week of maand netjes in het midden tussen de pijlen.",
          en: "At the top of your Calendar, Day, Week, Month and Year now sit on one row, Block time and Block treatment side by side, and the week or month neatly centred between the arrows.",
          es: "Arriba en tu Agenda, Día, Semana, Mes y Año ahora están en una fila, Bloquear hora y Bloquear tratamiento uno al lado del otro, y la semana o el mes bien centrados entre las flechas.",
        },
      },
    ],
  },
  {
    // 30-11-2026 (avond): weekweergave als tijdrooster (TTNB, Esther: "Mane un
    // day agenda pero e day agenda pone den week"). Geen gestapelde blokkades
    // en geen "+3" meer; op de telefoon veeg je opzij door de week.
    id: "2026-11-30d",
    date: "2026-11-30",
    title: { nl: "Een duidelijker weekoverzicht", en: "A clearer week view", es: "Una vista semanal más clara" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "De week in de Agenda ziet er nu uit als zeven dagagenda's naast elkaar: elke afspraak en elke geblokkeerde tijd staat op z'n eigen tijd, zonder \"+3\" en zonder stapel blokkades bovenaan. Op de telefoon veeg je opzij voor de rest van de week. Tik op een afspraak om hem te openen, of op een dag voor de dagweergave.",
          en: "The week in your Calendar now looks like seven day agendas side by side: every appointment and every blocked time sits at its own time, with no \"+3\" and no pile of blocks at the top. On your phone, swipe sideways for the rest of the week. Tap an appointment to open it, or a day for the day view.",
          es: "La semana en tu Agenda ahora se ve como siete agendas diarias una al lado de otra: cada cita y cada horario bloqueado está en su propia hora, sin \"+3\" y sin bloqueos amontonados arriba. En el móvil, desliza hacia el lado para ver el resto de la semana. Toca una cita para abrirla, o un día para la vista diaria.",
        },
      },
    ],
  },
  {
    // 30-11-2026 (avond): extra's kopiëren naar andere diensten (TTB: "copy and
    // paste the time the name and the price so i dont have to do it over and
    // over") + rustiger dienstkaarten en extra's-rijen.
    id: "2026-11-30c",
    date: "2026-11-30",
    title: { nl: "Extra's in één keer kopiëren", en: "Copy extras in one go", es: "Copia extras de una vez" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Dezelfde extra's bij meerdere diensten? Open een dienst bij Diensten, ga naar Extra's en tik op Kopieer naar andere diensten. Kies welke extra's en naar welke diensten (of een hele categorie): naam, prijs en tijd gaan mee, en wat er al staat wordt overgeslagen.",
          en: "Same extras on several services? Open a service in Services, go to Extras and tap Copy to other services. Pick which extras and which services (or a whole category): name, price and time come along, and anything already there is skipped.",
          es: "¿Los mismos extras en varios servicios? Abre un servicio en Servicios, ve a Extras y toca Copiar a otros servicios. Elige qué extras y a qué servicios (o una categoría entera): nombre, precio y tiempo se copian, y lo que ya existe se omite.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Diensten en extra's staan op de telefoon strakker: de naam krijgt de volle breedte, de prijs staat eronder en extra's nemen minder ruimte in.",
          en: "Services and extras look tidier on your phone: the name gets the full width, the price sits underneath and extras take up less space.",
          es: "Los servicios y extras se ven más ordenados en el móvil: el nombre ocupa todo el ancho, el precio va debajo y los extras ocupan menos espacio.",
        },
      },
    ],
  },
  {
    // 30-11-2026 (later): icoon per dienst (TTB: "every salon can add their
    // own ... or none at all, only text"). services.icon.
    id: "2026-11-30b",
    date: "2026-11-30",
    title: { nl: "Kies een icoon per dienst", en: "Pick an icon for each service", es: "Elige un icono para cada servicio" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Een dienst zonder foto krijgt nu een passend icoon: een gelakte nagel bij nagels, een schaar bij knippen, een oog bij wenkbrauwen. Niet goed gekozen? Open de dienst bij Diensten, tik op Foto/icoon en kies zelf een icoon, of Geen voor alleen de naam. Je boekingspagina toont meteen je keuze.",
          en: "A service without a photo now gets a matching icon: a polished nail for nails, scissors for haircuts, an eye for brows. Not the right one? Open the service in Services, tap Photo/icon and pick your own, or None to show the name only. Your booking page shows your choice right away.",
          es: "Un servicio sin foto ahora tiene un icono adecuado: una uña pintada para uñas, unas tijeras para cortes, un ojo para cejas. ¿No es el correcto? Abre el servicio en Servicios, toca Foto/icono y elige el tuyo, o Ninguno para mostrar solo el nombre. Tu página de reservas muestra tu elección al instante.",
        },
      },
    ],
  },
  {
    // 30-11-2026: betaalwijze achteraf wijzigen (TTNB: "I want to be able to
    // edit that it was not bank transfer").
    id: "2026-11-30a",
    date: "2026-11-30",
    title: { nl: "Betaalwijze achteraf aanpassen", en: "Change the payment method afterwards", es: "Cambiar la forma de pago después" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Verkeerd aangetikt bij het afronden? Tik in een afspraak naast Betaald op Wijzig, of in Facturen op het €-knopje, en kies Contant, Pin, Overschrijving of Nog niet betaald. Je kasboek, rapporten en Nog te ontvangen passen zich meteen aan.",
          en: "Tapped the wrong one when completing? In an appointment tap Change next to Paid, or the € button in Invoices, and pick Cash, Card, Bank transfer or Not paid yet. Your cash book, reports and To receive update right away.",
          es: "¿Tocaste la opción equivocada al finalizar? En una cita toca Cambiar junto a Pagado, o el botón € en Facturas, y elige Efectivo, Tarjeta, Transferencia o Aún no pagado. Tu libro de caja, informes y Por cobrar se actualizan al instante.",
        },
      },
    ],
  },
  {
    // 29-11-2026 (avond, nog later): het beleid van de salon onder de
    // bevestigingsmail.
    id: "2026-11-29e",
    date: "2026-11-29",
    title: { nl: "Je beleid in de bevestigingsmail", en: "Your policy in the confirmation email", es: "Tu política en el correo de confirmación" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Heb je een boekingsbeleid ingesteld, dan staat dat nu ook onderaan de bevestigingsmail aan je klant, in de taal van de mail. Zo heeft je klant je afspraken over annuleren en te laat komen altijd bij de hand.",
          en: "If you've set a booking policy, it now also appears at the bottom of the confirmation email to your client, in the email's language. That way your client always has your rules on cancelling and arriving late at hand.",
          es: "Si has configurado una política de reservas, ahora también aparece al final del correo de confirmación a tu cliente, en el idioma del correo. Así tu cliente siempre tiene a mano tus normas sobre cancelaciones y retrasos.",
        },
      },
    ],
  },
  {
    // 29-11-2026 (avond, later): blokkade aanpassen én opheffen in één venster.
    id: "2026-11-29d",
    date: "2026-11-29",
    title: { nl: "Blokkade aanpassen of opheffen in één keer", en: "Edit or remove a block in one place", es: "Editar o quitar un bloqueo en un solo lugar" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Tik in de dagweergave van je agenda op een geblokkeerde tijd: je kunt hem meteen aanpassen of met Deblokkeer weghalen. Je hoeft niet meer naar beneden te scrollen naar de lijst onder de agenda.",
          en: "Tap a blocked time in your calendar's day view: you can edit it right away or remove it with Unblock. No more scrolling down to the list under the calendar.",
          es: "Toca un horario bloqueado en la vista diaria de tu agenda: puedes editarlo al instante o quitarlo con Desbloquear. Ya no hace falta bajar hasta la lista debajo de la agenda.",
        },
      },
      {
        kind: "improved", audience: ["staff"],
        text: {
          nl: "In het venster van een blokkade staat nu ook de knop Deblokkeer, zodat je hem daar direct kunt weghalen.",
          en: "A block's window now also has an Unblock button, so you can remove it right there.",
          es: "La ventana de un bloqueo ahora también tiene el botón Desbloquear, para quitarlo ahí mismo.",
        },
      },
    ],
  },
  {
    // 29-11-2026 (avond): de andere klantmails kregen dezelfde opmaak als de
    // bevestigingsmail.
    id: "2026-11-29c",
    date: "2026-11-29",
    title: { nl: "Alle klantmails in dezelfde stijl", en: "All client emails in the same style", es: "Todos los correos a clientes con el mismo estilo" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Ook de andere mails aan je klant hebben nu de nieuwe opmaak met icoontjes in jouw salonkleur: betaalverzoek en herinnering om te betalen, gewijzigde en geannuleerde afspraak, terugbetaling, factuur, afspraakherinnering en de wachtlijstmails. Bij een annulering staat er een knop om opnieuw bij jou te boeken. Ook deze mails passen zich aan als de telefoon van je klant in donkere modus staat.",
          en: "Your other emails to clients now have the new look too, with icons in your salon colour: payment request and payment reminder, changed and cancelled appointment, refund, invoice, appointment reminder and the waitlist emails. A cancellation email has a button to book with you again. These emails also adapt when your client's phone is in dark mode.",
          es: "Los demás correos a tus clientes también tienen ahora el nuevo diseño, con iconos en el color de tu salón: solicitud y recordatorio de pago, cita modificada y cancelada, reembolso, factura, recordatorio de cita y los correos de la lista de espera. El correo de cancelación tiene un botón para volver a reservar contigo. Estos correos también se adaptan cuando el teléfono de tu cliente está en modo oscuro.",
        },
      },
    ],
  },
  {
    // 29-11-2026 (later die dag): de bevestigingsmail kreeg de opmaak van het
    // scherm na het boeken.
    id: "2026-11-29b",
    date: "2026-11-29",
    title: { nl: "Nieuwe opmaak bevestigingsmail", en: "New look for the confirmation email", es: "Nuevo diseño del correo de confirmación" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "De bevestigingsmail aan je klant ziet er nu uit als het scherm na het boeken: wanneer, de behandeling met medewerker, je adres met een routelink en het totaal, elk met een eigen icoontje in jouw salonkleur. Ook de duur van de afspraak staat erbij. Staat de telefoon van je klant in donkere modus, dan past de mail zich in de meeste mailapps aan.",
          en: "The confirmation email to your client now looks like the screen after booking: when, the treatment with the team member, your address with a directions link and the total, each with its own icon in your salon colour. The length of the appointment is shown too. When your client's phone is in dark mode, the email adapts in most mail apps.",
          es: "El correo de confirmación a tu cliente ahora se ve como la pantalla después de reservar: cuándo, el tratamiento con la persona del equipo, tu dirección con un enlace para llegar y el total, cada uno con su icono en el color de tu salón. También aparece la duración de la cita. Si el teléfono de tu cliente está en modo oscuro, el correo se adapta en la mayoría de las apps de correo.",
        },
      },
    ],
  },
  {
    // 29-11-2026: verzoek van een salon — de agendaknoppen van het scherm na
    // het boeken ook in de bevestigingsmail (en de mail bij verzetten).
    id: "2026-11-29a",
    date: "2026-11-29",
    title: { nl: "Agendaknoppen in de bevestigingsmail", en: "Calendar buttons in the confirmation email", es: "Botones de calendario en el correo de confirmación" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "De bevestigingsmail aan je klant heeft nu ook de knoppen Google Agenda en Apple / Outlook, net als het scherm na het boeken. Zo kan je klant de afspraak ook later nog in de eigen agenda zetten. Verzet je een afspraak, dan staan de knoppen ook in die mail, met de nieuwe tijd.",
          en: "The confirmation email to your client now has the Google Calendar and Apple / Outlook buttons too, just like the screen after booking. That way your client can still add the appointment to their calendar later. If you move an appointment, that email has the buttons as well, with the new time.",
          es: "El correo de confirmación a tu cliente ahora también tiene los botones Google Calendar y Apple / Outlook, igual que la pantalla después de reservar. Así tu cliente puede añadir la cita a su calendario más tarde. Si cambias una cita, ese correo también tiene los botones, con la nueva hora.",
        },
      },
    ],
  },
  {
    // 28-11-2026: verzoek van een salon — klant boekt na een maand dezelfde
    // behandeling met één tik (kaart op de boekingspagina + link in de mail).
    id: "2026-11-28a",
    date: "2026-11-28",
    title: { nl: "Klanten boeken opnieuw met één tik", en: "Clients book again in one tap", es: "Tus clientes reservan de nuevo con un toque" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Komt een klant terug op je boekingspagina, dan staat bovenaan \"Opnieuw boeken\" met de vorige behandeling, extra's en medewerker. Eén tik en alleen de dag en tijd moeten nog gekozen worden. De knop in de herinneringsmail om opnieuw te boeken opent nu ook meteen die keuze.",
          en: "When a client comes back to your booking page, \"Book again\" shows at the top with their last treatment, extras and team member. One tap and only the day and time are left to pick. The button in the reminder email to book again now opens that same choice too.",
          es: "Cuando un cliente vuelve a tu página de reservas, arriba aparece \"Reservar de nuevo\" con su último tratamiento, extras y profesional. Con un toque solo falta elegir día y hora. El botón del correo recordatorio para volver a reservar ahora abre también esa misma selección.",
        },
      },
    ],
  },
  {
    // 27-11-2026: vervolg op 2026-11-27a — "Geen voorkeur" in "+ Afspraak"
    // maakte afspraken zonder medewerker; nu kiest de app een vrije.
    id: "2026-11-27b",
    date: "2026-11-27",
    title: { nl: "\"Geen voorkeur\" kiest een vrije medewerker", en: "\"No preference\" picks a free team member", es: "\"Sin preferencia\" elige a alguien libre" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Kies je bij een nieuwe afspraak \"Geen voorkeur\", dan kiest Vellu nu zelf een medewerker die de behandeling doet en op dat moment vrij is. Je ziet vóór het opslaan wie het wordt. Is niemand vrij, dan kies je zelf.",
          en: "If you choose \"No preference\" for a new appointment, Vellu now picks a team member who does the treatment and is free at that time. You see who it will be before you save. If nobody is free, you choose yourself.",
          es: "Si eliges \"Sin preferencia\" en una cita nueva, Vellu elige ahora a un miembro del equipo que hace el tratamiento y está libre a esa hora. Ves quién será antes de guardar. Si nadie está libre, eliges tú.",
        },
      },
    ],
  },
  {
    // 27-11-2026: TTNB zag een afspraak pas na herladen. Oorzaak: agenda op
    // "Esther" gefilterd + afspraak zonder medewerker → verborgen, tijd "vrij".
    id: "2026-11-27a",
    date: "2026-11-27",
    title: { nl: "Agenda: afspraken zonder medewerker blijven zichtbaar", en: "Calendar: appointments without a stylist stay visible", es: "Agenda: las citas sin estilista siguen visibles" },
    items: [
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Filter je je agenda op een medewerker, dan zie je nu ook afspraken waar nog niemand aan gekoppeld is, met het label \"Geen medewerker\". Eerder verdwenen die uit het filter en stond die tijd als vrij. Plan je een afspraak in terwijl het filter aan staat, dan is die medewerker al ingevuld.",
          en: "When you filter your calendar by a team member, you now also see appointments that nobody is assigned to yet, labelled \"No stylist\". Before, they disappeared from the filter and that time showed as free. If you add an appointment while the filter is on, that team member is already filled in.",
          es: "Si filtras tu agenda por un miembro del equipo, ahora también ves las citas que aún no tienen a nadie asignado, con la etiqueta \"Sin estilista\". Antes desaparecían del filtro y esa hora aparecía como libre. Si agendas una cita con el filtro activado, ese miembro del equipo ya viene elegido.",
        },
      },
    ],
  },
  {
    // 26-11-2026: klantenstop ook per medewerker (open / klanten van de salon /
    // eigen klanten), gevraagd door dezelfde salon als 2026-11-26a.
    id: "2026-11-26b",
    date: "2026-11-26",
    title: { nl: "Klantenstop per medewerker", en: "Pause new clients per team member", es: "Pausa de clientes nuevos por miembro del equipo" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Je kunt nu per medewerker kiezen wie haar online mag boeken. In Instellingen → Team kies je bij elke medewerker: Open voor nieuwe klanten, Alleen klanten van de salon, of Alleen eigen klanten (wie al een afspraak bij haar had, of wie je zelf onder Klanten zette en nog nooit een afspraak had). Op je boekingspagina staat dat bij haar naam, en het geldt ook voor de wachtlijst; nieuwe klanten kunnen bij een collega boeken die wel open staat. Je medewerkers kunnen dit ook zelf instellen in hun app, tenzij je in Instellingen → Planning & boekingen \"Medewerkers mogen dit zelf instellen\" uitzet. Staat de klantenstop voor de hele salon aan, dan gaat die altijd voor.",
          en: "You can now choose per team member who may book them online. In Settings → Team, pick for each team member: Open to new clients, Salon clients only, or Own clients only (people who already had an appointment with them, or whom you added yourself under Clients and who has never had an appointment). Your booking page shows this next to their name, and it applies to the waitlist too; new clients can still book with a colleague who is open to new clients. Your team members can also set this themselves in their app, unless you turn that off in Settings → Schedule & bookings. If \"Not taking new clients\" is on for the whole salon, that always comes first.",
          es: "Ahora puedes elegir por miembro del equipo quién puede reservar con ella online. En Ajustes → Equipo eliges para cada miembro: Abierta a clientes nuevos, Solo clientes del salón o Solo clientes propios (quien ya tuvo una cita con ella, o a quien tú añadiste en Clientes y aún no tuvo ninguna cita). Tu página de reservas lo muestra junto a su nombre, y también vale para la lista de espera; los clientes nuevos pueden reservar con una compañera que sí esté abierta a clientes nuevos. Tu equipo también puede ajustarlo en su app, salvo que lo desactives en Ajustes → Horario y reservas. Si \"No aceptar clientes nuevos\" está activado para todo el salón, eso siempre tiene prioridad.",
        },
      },
      {
        kind: "new", audience: ["staff"],
        text: {
          nl: "Zit je vol? In Instellingen → Werktijden kies je onder \"Nieuwe klanten\" wie je online mag boeken: Open voor nieuwe klanten, Alleen klanten van de salon, of Alleen eigen klanten (wie al een afspraak bij jou had, of wie de salon zelf onder Klanten zette en nog nooit een afspraak had). Bepaalt je salon dit, dan zie je daar je huidige keuze.",
          en: "Fully booked? In Settings → Hours, under \"New clients\", choose who may book you online: Open to new clients, Salon clients only, or Own clients only (people who already had an appointment with you, or whom the salon added itself under Clients and who has never had an appointment). If your salon decides this, you'll see your current choice there.",
          es: "¿Tienes la agenda llena? En Ajustes → Horario, en \"Clientes nuevos\", eliges quién puede reservar contigo online: Abierta a clientes nuevos, Solo clientes del salón o Solo clientes propios (quien ya tuvo una cita contigo, o a quien el salón añadió en Clientes y aún no tuvo ninguna cita). Si tu salón lo decide, ahí ves tu elección actual.",
        },
      },
    ],
  },
  {
    // 25-11: gevraagd door een salon die vol zit met vaste klanten.
    id: "2026-11-26a",
    date: "2026-11-26",
    title: { nl: "Klantenstop: alleen bestaande klanten boeken online", en: "Pause new clients: only existing clients book online", es: "Pausa de clientes nuevos: solo los clientes existentes reservan online" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Zit je vol? Zet in Instellingen → Planning & boekingen de klantenstop aan. Dan kunnen alleen bestaande klanten nog online boeken en zich op de wachtlijst zetten: iemand in je klantenlijst met hetzelfde e-mailadres, of met hetzelfde telefoonnummer als je van die klant geen e-mailadres hebt. Nieuwe mensen zien op je boekingspagina dat je op dit moment geen nieuwe klanten aanneemt; wie toch probeert te boeken, krijgt een knop om je te bereiken. Je eigen e-mailadres of nummer telt niet als klant, dus test met het adres van een klant. Zelf kun je in je agenda altijd iedereen inplannen.",
          en: "Fully booked? Turn on \"Not taking new clients\" in Settings → Schedule & bookings. Only existing clients can then book online and join the waitlist: someone in your client list with the same email address, or with the same phone number if you don't have their email address. New people see on your booking page that you're not taking new clients right now; anyone who tries to book anyway gets a button to reach you. Your own email address or number doesn't count as a client, so test with a client's address. You can always book anyone yourself in your agenda.",
          es: "¿Tienes la agenda llena? Activa \"No aceptar clientes nuevos\" en Ajustes → Horario y reservas. Así solo los clientes existentes pueden reservar online y apuntarse a la lista de espera: alguien de tu lista de clientes con el mismo correo electrónico, o con el mismo número de teléfono si no tienes su correo. Las personas nuevas ven en tu página de reservas que ahora mismo no aceptas clientes nuevos; quien intente reservar de todos modos recibe un botón para contactarte. Tu propio correo o número no cuenta como cliente, así que prueba con el correo de un cliente. Tú siempre puedes agendar a cualquiera en tu agenda.",
        },
      },
    ],
  },
  {
    // 17-11: sinds 11-11 (naam bovenaan) vulde het onthouden pas iets in nadat
    // de klant haar naam al had getypt. Nu meteen bij het openen.
    id: "2026-11-17a",
    date: "2026-11-17",
    title: { nl: "Terugkerende klanten hoeven niets opnieuw in te vullen", en: "Returning clients don't have to fill in their details again", es: "Los clientes que vuelven no tienen que rellenar sus datos otra vez" },
    items: [
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Boekt een klant opnieuw op je boekingspagina vanaf dezelfde telefoon of computer, dan staan haar naam, e-mail en telefoonnummer weer meteen ingevuld. Is het iemand anders, dan maakt \"Niet jij?\" de velden leeg.",
          en: "When a client books again on your booking page from the same phone or computer, their name, email and phone number are filled in right away again. If it's someone else, \"Not you?\" clears the fields.",
          es: "Cuando un cliente vuelve a reservar en tu página de reservas desde el mismo teléfono u ordenador, su nombre, correo y teléfono vuelven a aparecer rellenados enseguida. Si es otra persona, \"¿No eres tú?\" vacía los campos.",
        },
      },
    ],
  },
  {
    // 16-11: de hele VS-update in één blok (fase 1 4a8bce7 + fase 2 6a9b083 +
    // fase 3). Bewust pas nu: de VS wordt als geheel aangekondigd.
    id: "2026-11-16a",
    date: "2026-11-16",
    title: { nl: "Vellu werkt nu ook in de Verenigde Staten", en: "Vellu now works in the United States", es: "Vellu ya funciona en Estados Unidos" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Salons in de Verenigde Staten kunnen Vellu nu gebruiken. Kies bij het aanmelden of in Instellingen het land Verenigde Staten en je tijdzone (Eastern, Central, Mountain, Arizona, Pacific, Alaska of Hawaï). De agenda, herinneringen en mails volgen die tijdzone, telefoonnummers krijgen +1, en sales tax vul je zelf in met je eigen percentage.",
          en: "Salons in the United States can now use Vellu. Choose United States as your country at signup or in Settings, plus your time zone (Eastern, Central, Mountain, Arizona, Pacific, Alaska or Hawaii). The calendar, reminders and emails follow that time zone, phone numbers get +1, and you enter your own sales tax percentage.",
          es: "Los salones en Estados Unidos ya pueden usar Vellu. Elige Estados Unidos como país al registrarte o en Ajustes, y tu zona horaria (Eastern, Central, Mountain, Arizona, Pacific, Alaska o Hawái). La agenda, los recordatorios y los correos siguen esa zona horaria, los teléfonos llevan +1 y el sales tax lo indicas tú con tu propio porcentaje.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Voor salons in de Verenigde Staten staan tijden, bedragen en datums op z'n Amerikaans: 2:30 PM, $1,234.50 en datums in cijfers met de maand eerst (11/19/2026). In de app, op de boekingspagina, in mails, facturen en rapporten. Salons in andere landen houden hun eigen notatie.",
          en: "For salons in the United States, times, amounts and dates are written the American way: 2:30 PM, $1,234.50 and the month first (November 19, 11/19/2026). In the app, on the booking page, in emails, invoices and reports. Salons in other countries keep their own style.",
          es: "Para los salones en Estados Unidos, las horas, importes y fechas se escriben al estilo estadounidense: 2:30 PM, $1,234.50 y las fechas en números con el mes primero (11/19/2026). En la app, en la página de reservas, en los correos, las facturas y los informes. Los salones de otros países mantienen su formato.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Afspraken die Vellu in je Google Agenda zet, staan nu in de taal en de munt van je salon. Ze waren altijd in het Nederlands en met een euroteken.",
          en: "Appointments Vellu adds to your Google Calendar now use your salon's language and currency. They always used to be in Dutch with a euro sign.",
          es: "Las citas que Vellu añade a tu Google Calendar ahora están en el idioma y la moneda de tu salón. Antes siempre aparecían en neerlandés y con el símbolo del euro.",
        },
      },
    ],
  },
  {
    // 12-11 (zevende): salontaal zelf kiezen (profiles.salon_lang). Bij het
    // aanmelden en in Instellingen → Salon; voorheen volgde de taal uit het land.
    id: "2026-11-12g",
    date: "2026-11-12",
    title: { nl: "Kies de taal van je salon", en: "Choose your salon's language", es: "Elige el idioma de tu salón" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "In Instellingen → Salon kies je nu de taal van je salon: Nederlands, Engels of Spaans. Daarin mailt Vellu je, en klanten van afspraken die je zelf invoert krijgen hun mails in die taal.",
          en: "In Settings → Salon you can now choose your salon's language: Dutch, English or Spanish. Vellu emails you in it, and clients of appointments you add yourself get their emails in it.",
          es: "En Ajustes → Salón ahora eliges el idioma de tu salón: neerlandés, inglés o español. Vellu te escribe en ese idioma, y los clientes de las citas que añades tú reciben sus correos en él.",
        },
      },
    ],
  },
  {
    // 12-11 (zesde): codes verhuizen mee (move_client_codes), inloopklanten met
    // alleen een voornaam op een eigen kaart (los:<id>), "." / "none" telt niet
    // als e-mailadres, samenvoegen van twee kaarten zonder e-mailadres.
    id: "2026-11-12f",
    date: "2026-11-12",
    title: { nl: "Klantkaarten kloppen beter", en: "More accurate client cards", es: "Fichas de cliente más precisas" },
    items: [
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Pas je het e-mailadres van een klant aan of voeg je twee klanten samen, dan gaan haar stempelkaart- en verjaardagscodes nu mee naar het nieuwe adres.",
          en: "When you change a client's email address or merge two clients, their stamp-card and birthday codes now move to the new address too.",
          es: "Si cambias el correo de un cliente o combinas dos clientes, sus códigos de la tarjeta de sellos y de cumpleaños ahora pasan también a la nueva dirección.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Inloopklanten met alleen een voornaam en geen e-mail of telefoon staan niet meer samen op één kaart. Dezelfde klant? Voeg de kaarten samen, ook als ze geen e-mailadres hebben.",
          en: "Walk-in clients with only a first name and no email or phone no longer end up on one shared card. Same client? Merge the cards, even without an email address.",
          es: "Los clientes sin cita con solo un nombre y sin correo ni teléfono ya no quedan juntos en una ficha. ¿Es el mismo cliente? Combina las fichas, también sin correo.",
        },
      },
    ],
  },
  {
    // 12-11 (vijfde): verjaardag per klant uit (O2-10, manual_clients.birthday_off),
    // klantrijen per salon (clients.owner_id) en medewerkers wijzigen afspraken
    // via de server (staff_update_appointment / staff_create_appointment).
    id: "2026-11-12e",
    date: "2026-11-12",
    title: { nl: "Verjaardag per klant uitzetten", en: "Turn off birthdays per client", es: "Desactivar cumpleaños por cliente" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Op de klantkaart kun je nu \"Geen verjaardagsbericht\" aanzetten: die klant krijgt dan geen felicitatie en geen kortingscode, ook als ze haar verjaardag zelf bij het boeken invulde.",
          en: "You can now tick \"No birthday message\" on a client card: that client then gets no birthday wish or discount code, even if they entered their birthday when booking.",
          es: "Ahora puedes marcar \"No enviar felicitación\" en la ficha del cliente: ese cliente no recibe felicitación ni código de descuento, aunque haya indicado su cumpleaños al reservar.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Klantgegevens uit boekingen zijn nu per salon afgeschermd: wat een klant bij jou invult, ziet geen andere salon, ook niet als ze daar met hetzelfde e-mailadres boekt.",
          en: "Client details from bookings are now kept per salon: what a client enters with you is not visible to any other salon, even if they book there with the same email.",
          es: "Los datos de clientes de las reservas ahora se guardan por salón: lo que un cliente indica contigo no lo ve ningún otro salón, aunque reserve allí con el mismo correo.",
        },
      },
    ],
  },
  {
    // 12-11 (vierde): audit punten 1 en 7. Dubbele klantkaarten (trigger
    // manual_clients_no_duplicate) en boekingsbeleid in het Spaans
    // (booking_policy_es). Punt 9 (Google-zin uit het verzetvenster) bewust
    // niet in de notes.
    id: "2026-11-12d",
    date: "2026-11-12",
    title: { nl: "Je beleid nu ook in het Spaans", en: "Your policy now in Spanish too", es: "Tu política ahora también en español" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Je boekingsbeleid staat nu ook in het Spaans op je boekingspagina; Spaanstalige klanten zagen eerst de Engelse tekst. Vellu vertaalt het als je je instellingen opslaat.",
          en: "Your booking policy now also appears in Spanish on your booking page; Spanish-speaking clients used to see the English text. Vellu translates it when you save your settings.",
          es: "Tu política de reservas ahora también aparece en español en tu página de reservas; antes los clientes hispanohablantes veían el texto en inglés. Puedes editarla en Ajustes.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Voeg je een klant toe die er al staat (zelfde naam en e-mailadres), dan komt er geen tweede kaart meer bij. Ontbrekende gegevens, zoals een telefoonnummer, worden op de bestaande kaart aangevuld.",
          en: "Adding a client who is already in your list (same name and email) no longer creates a second card. Missing details, such as a phone number, are added to the existing card.",
          es: "Si añades un cliente que ya está en tu lista (mismo nombre y correo), ya no se crea una segunda ficha. Los datos que faltan, como un teléfono, se completan en la ficha existente.",
        },
      },
    ],
  },
  {
    // 12-11 (derde): planreview. Klant-export op elk plan. De Kassa-tab is nu
    // ook voor Starter zichtbaar (met uitleg + upgrade) en eigen logins voor
    // medewerkers zijn Professional; die twee bewust niet in de notes.
    id: "2026-11-12c",
    date: "2026-11-12",
    title: { nl: "Je klantenlijst, altijd van jou", en: "Your client list, always yours", es: "Tu lista de clientes, siempre tuya" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Je klantenlijst exporteren (CSV) kan nu op elk abonnement, ook op Starter. Je vindt het bij Instellingen → Klanten & marketing.",
          en: "Exporting your client list (CSV) now works on every plan, including Starter. You'll find it under Settings → Clients & marketing.",
          es: "Exportar tu lista de clientes (CSV) ahora funciona en todos los planes, también en Starter. Lo encuentras en Ajustes → Clientes y marketing.",
        },
      },
    ],
  },
  {
    // 12-11 (tweede): boekingspagina-ronde, punten 6 en 8. Accent als tekst
    // leesbaar (accentTextOn) en prijzen zonder ",00" (fmtPrice).
    id: "2026-11-12b",
    date: "2026-11-12",
    title: { nl: "Je boekingspagina: beter leesbaar", en: "Your booking page: easier to read", es: "Tu página de reservas: más fácil de leer" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Tekst in je merkkleur (prijzen, \"vandaag\" bij je openingstijden) is nu altijd goed leesbaar. Is je kleur licht, dan gebruikt de pagina voor tekst een diepere tint van dezelfde kleur. Knoppen houden je eigen kleur.",
          en: "Text in your brand colour (prices, \"today\" in your opening hours) is now always easy to read. If your colour is light, the page uses a deeper shade of the same colour for text. Buttons keep your own colour.",
          es: "El texto en el color de tu marca (precios, \"hoy\" en tu horario) ahora siempre se lee bien. Si tu color es claro, la página usa un tono más profundo del mismo color para el texto. Los botones mantienen tu color.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Prijzen op je boekingspagina staan zonder \",00\": €38 in plaats van €38,00. Met centen blijft het zoals het was, bijvoorbeeld €37,50.",
          en: "Prices on your booking page show without \",00\": €38 instead of €38,00. Prices with cents stay as they were, for example €37,50.",
          es: "Los precios en tu página de reservas se muestran sin \",00\": €38 en vez de €38,00. Con céntimos se quedan igual, por ejemplo €37,50.",
        },
      },
    ],
  },
  {
    // 12-11: boekingspagina-ronde, punt 7. Gestructureerde gegevens (JSON-LD,
    // salonSchema.js). De opgeschoonde plaats bovenaan (splitPlace) zit in
    // dezelfde deploy maar bewust NIET in deze notes (Faisal 12-11).
    id: "2026-11-12a",
    date: "2026-11-12",
    title: { nl: "Je boekingspagina in Google", en: "Your booking page in Google", es: "Tu página de reservas en Google" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Google krijgt nu je adres, openingstijden, telefoonnummer, prijzen en beoordeling in zijn eigen vorm mee. Zo begrijpt Google je pagina beter en kan het die gegevens bij zoekresultaten tonen.",
          en: "Google now gets your address, opening hours, phone number, prices and rating in its own format. That helps Google understand your page and lets it show those details in search results.",
          es: "Google recibe ahora tu dirección, horario, teléfono, precios y valoración en su propio formato. Así entiende mejor tu página y puede mostrar esos datos en los resultados de búsqueda.",
        },
      },
    ],
  },
  {
    // 11-11 (achtste): boekingspagina-ronde, punten 4-5. Stap Gegevens zonder
    // rood vooraf, naam eerst, labels boven de velden; compactere kop in de
    // telefoon-boekflow.
    id: "2026-11-11h",
    date: "2026-11-11",
    title: { nl: "Boeken op de telefoon: rustiger en ruimer", en: "Booking on phones: calmer and roomier", es: "Reservar en el móvil: más tranquilo y espacioso" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Bij het invullen van hun gegevens zien klanten geen rode melding meer voordat ze iets getypt hebben. Ontbreekt er iets, dan wijst de knop Volgende het veld aan. Naam staat nu eerst en elk veld heeft een label erboven.",
          en: "When filling in their details, clients no longer see a red message before they've typed anything. If something is missing, the Next button points to that field. Name now comes first and every field has a label above it.",
          es: "Al rellenar sus datos, los clientes ya no ven un aviso rojo antes de escribir nada. Si falta algo, el botón Siguiente señala ese campo. El nombre va primero y cada campo tiene una etiqueta encima.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Op de telefoon neemt de bovenkant van het boeken minder ruimte in: je foto, logo en naam staan in één smalle strook, zodat klanten meer van elke stap zien.",
          en: "On phones the top of the booking steps takes less space: your photo, logo and name sit in one slim strip, so clients see more of each step.",
          es: "En el móvil la parte superior de los pasos de reserva ocupa menos espacio: tu foto, logo y nombre están en una franja estrecha, para que los clientes vean más de cada paso.",
        },
      },
    ],
  },
  {
    // 11-11 (zevende): boekingspagina-ronde, punten 1-3. De wachtlijstfix van
    // 05-10 (42768bd) stond alleen op een zijtak; de serverhelft was wel live.
    // Plus kleine foto's via Supabase en een leesbare bovenkant.
    id: "2026-11-11g",
    date: "2026-11-11",
    title: { nl: "Je boekingspagina: sneller en duidelijker", en: "Your booking page: faster and clearer", es: "Tu página de reservas: más rápida y clara" },
    items: [
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Na je laatste tijd van vandaag bood je boekingspagina klanten nog de wachtlijst voor vandaag aan. Nu springt de pagina naar de eerste dag met vrije tijden, en de wachtlijst staat alleen nog bij volgeboekte dagen.",
          en: "After today's last time, your booking page still offered clients the waitlist for today. It now jumps to the first day with free times, and the waitlist only shows on fully booked days.",
          es: "Después de tu última hora de hoy, tu página de reservas aún ofrecía la lista de espera para hoy. Ahora salta al primer día con horas libres y la lista de espera solo aparece en días completos.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Je foto's laden op de telefoon veel sneller: in kleine vakjes staat nu een kleine versie in plaats van de hele foto. Op een volle pagina scheelt dat zo'n 2 MB.",
          en: "Your photos load much faster on phones: small spots now show a small version instead of the full photo. On a full page that saves about 2 MB.",
          es: "Tus fotos cargan mucho más rápido en el móvil: los espacios pequeños muestran ahora una versión pequeña en vez de la foto entera. En una página completa ahorra unos 2 MB.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Bovenaan je boekingspagina zijn je plaatsnaam en de regel eronder beter te lezen op een drukke omslagfoto.",
          en: "At the top of your booking page, your city and the line below it are easier to read on a busy cover photo.",
          es: "Arriba en tu página de reservas, tu ciudad y la línea de debajo se leen mejor sobre una foto de portada llena de detalles.",
        },
      },
    ],
  },
  {
    // 11-11 (zesde): het inlezen vertaalde ook in de eigen taal ("Lash lift
    // incl. tint" werd "incl. verven", "Mini facial" werd "Mini
    // gezichtsbehandeling"). Nu precies zoals op de lijst.
    id: "2026-11-11f",
    date: "2026-11-11",
    title: { nl: "Namen zoals op je prijslijst", en: "Names as on your price list", es: "Nombres como en tu lista" },
    items: [
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Prijslijst inlezen: de namen van je behandelingen blijven precies zoals ze op je lijst staan, ook Engelse woorden als facial of tint. Alleen de andere talen worden vertaald.",
          en: "Read price list: your treatment names stay exactly as they are on your list. Only the other languages are translated.",
          es: "Leer lista de precios: los nombres de tus tratamientos se quedan exactamente como en tu lista. Solo se traducen los otros idiomas.",
        },
      },
    ],
  },
  {
    // 11-11 (vijfde): venster "Prijslijst inlezen" bij Diensten had geen
    // kruisje (alleen "Liever zelf invoeren") en de tekst viel op de iPhone
    // terug op Times.
    id: "2026-11-11e",
    date: "2026-11-11",
    title: { nl: "Prijslijst inlezen", en: "Read price list", es: "Leer lista de precios" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Het venster Prijslijst inlezen (bij Diensten) sluit je nu ook met het kruisje rechtsboven, en de tekst staat in het juiste lettertype.",
          en: "You can now close the Read price list window (under Services) with the X at the top right, and its text uses the right font.",
          es: "Ahora puedes cerrar la ventana Leer lista de precios (en Servicios) con la X arriba a la derecha, y el texto usa la fuente correcta.",
        },
      },
    ],
  },
  {
    // 11-11 (vierde): kaart pas na een klik (9c5fbd3) en daarom ook op de
    // salonpagina geen cookiebanner meer. Homepage-wijzigingen van dezelfde
    // dag staan hier niet in: die zien salons niet in hun eigen pagina.
    id: "2026-11-11d",
    date: "2026-11-11",
    title: { nl: "Geen cookiebanner meer", en: "No more cookie banner", es: "Sin aviso de cookies" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Boekingspagina: je klanten krijgen geen cookiebanner meer. De kaart van Google laadt pas als een klant op Kaart tonen tikt; zonder die tik gaat er niets naar Google en is een banner niet nodig. Open in Maps werkt zoals altijd.",
          en: "Booking page: your clients no longer see a cookie banner. The Google map only loads when a client taps Show map; without that tap nothing goes to Google, so no banner is needed. Open in Maps works as always.",
          es: "Página de reservas: tus clientes ya no ven el aviso de cookies. El mapa de Google solo se carga cuando un cliente toca Mostrar mapa; sin ese toque no se envía nada a Google, así que no hace falta el aviso. Abrir en Maps funciona como siempre.",
        },
      },
    ],
  },
  {
    // 11-11 (derde): Beauty By Eydy toonde "Vanaf $0,00" door een variant
    // "Extra time" van 0.
    id: "2026-11-11c",
    date: "2026-11-11",
    title: { nl: "Juiste vanaf-prijs", en: "Correct 'from' price", es: "Precio 'desde' correcto" },
    items: [
      {
        kind: "fix", audience: ["owner", "staff"],
        text: {
          nl: "Heeft een behandeling een variant van €0 (bijvoorbeeld \"Extra tijd\")? Die telt niet meer mee voor de vanaf-prijs, dus je boekingspagina toont niet langer \"Vanaf €0,00\".",
          en: "Does a treatment have a €0 variant (for example \"Extra time\")? It no longer counts for the 'from' price, so your booking page no longer shows \"From €0,00\".",
          es: "¿Un tratamiento tiene una variante de €0 (por ejemplo \"Tiempo extra\")? Ya no cuenta para el precio 'desde', así que tu página de reservas ya no muestra \"Desde €0,00\".",
        },
      },
    ],
  },
  {
    // 11-11 (tweede): klanten importeren nam alleen CSV; de exports van andere
    // systemen zijn vaak Excel.
    id: "2026-11-11b",
    date: "2026-11-11",
    title: { nl: "Klanten importeren uit Excel", en: "Import clients from Excel", es: "Importar clientes desde Excel" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Je klantenlijst importeren kan nu ook met een Excel-bestand (.xlsx), niet alleen met CSV: Klanten → Importeer, of Instellingen → Klanten & marketing.",
          en: "You can now import your client list from an Excel file (.xlsx) as well as CSV: Customers → Import, or Settings → Clients & marketing.",
          es: "Ahora puedes importar tu lista de clientes también desde un archivo de Excel (.xlsx), no solo CSV: Clientes → Importar, o Ajustes → Clientes y marketing.",
        },
      },
    ],
  },
  {
    // 11-11: salons stapten niet over omdat hun agenda weken vooruit in een
    // ander systeem stond. Nu: export erin, afspraken in één keer in Vellu.
    id: "2026-11-11",
    date: "2026-11-11",
    title: { nl: "Afspraken importeren", en: "Import appointments", es: "Importar citas" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Overstappen van een ander boekingssysteem? Zet je komende afspraken in één keer in je agenda met een Excel- of CSV-export: Agenda → Importeren, of Afspraken importeren op je dashboard. Je controleert alles eerst, en je klanten krijgen geen dubbele bevestiging.",
          en: "Switching from another booking system? Put your upcoming appointments into your calendar in one go with an Excel or CSV export: Calendar → Import, or Import appointments on your dashboard. You check everything first, and your clients don't get a double confirmation.",
          es: "¿Te cambias desde otro sistema de reservas? Pon tus próximas citas en tu agenda de una vez con una exportación de Excel o CSV: Agenda → Importar, o Importar citas en tu panel. Primero lo revisas todo y tus clientes no reciben una confirmación doble.",
        },
      },
    ],
  },
  {
    // 05-11: TTNB zag "58 dagen" op de factuur en "over 89 dagen" in de app
    // en wist niet welke klopte (allebei: 1 betaalde maand + 58 gratis dagen).
    id: "2026-11-05",
    date: "2026-11-05",
    title: { nl: "Duidelijker abonnement", en: "Clearer subscription", es: "Suscripción más clara" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Heb je gratis dagen van je referral-tegoed? Onder Abonnement zie je nu tot wanneer je betaald hebt en hoeveel dagen daarna gratis zijn. Je Vellu-factuur toont de betaalde maand en de gratis dagen apart.",
          en: "Got free days from your referral credit? Under Subscription you now see until when you have paid and how many days after that are free. Your Vellu invoice shows the paid month and the free days separately.",
          es: "¿Tienes días gratis por tu crédito de referidos? En Suscripción ahora ves hasta cuándo has pagado y cuántos días después son gratis. Tu factura de Vellu muestra el mes pagado y los días gratis por separado.",
        },
      },
    ],
  },
  {
    // 31-10: TTNB wilde in het maandoverzicht zien wie pinde of contant
    // betaalde, en waar korting op zat.
    id: "2026-10-31",
    date: "2026-10-31",
    title: { nl: "Betaalwijze en korting in je omzetrapport", en: "Payment method and discount in your revenue report", es: "Forma de pago y descuento en tu informe de ingresos" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Het omzetrapport (PDF en Excel) laat nu per afspraak zien hoe er betaald is (pin, contant, overschrijving) en hoeveel korting je gaf, met de reden erbij. Bovenaan staan de totalen per betaalwijze, handig om naast je kas en pinbonnen te leggen.",
          en: "The revenue report (PDF and Excel) now shows for each appointment how it was paid (card, cash, bank transfer) and how much discount you gave, with the reason. At the top you see the totals per payment method, handy to check against your cash and card slips.",
          es: "El informe de ingresos (PDF y Excel) ahora muestra en cada cita cómo se pagó (tarjeta, efectivo, transferencia) y cuánto descuento diste, con el motivo. Arriba ves los totales por forma de pago, útil para cuadrar la caja y los recibos de tarjeta.",
        },
      },
    ],
  },
  {
    // 26-10: TTNB wilde 2 kapotte nagels op een afspraak zetten via Bewerk;
    // extra's waren daar alleen aan/uit.
    id: "2026-10-26",
    date: "2026-10-26",
    title: { nl: "Aantal bij extra's", en: "Quantity for extras", es: "Cantidad en los extras" },
    items: [
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Afspraak bewerken: bij een extra die per stuk telt, zoals een kapotte nagel, kies je nu het aantal met − en +. De prijs gaat vanzelf mee.",
          en: "Edit appointment: for an extra charged per piece, such as a broken nail, you can now set the quantity with − and +. The price updates with it.",
          es: "Editar cita: en un extra que se cobra por unidad, como una uña rota, ahora eliges la cantidad con − y +. El precio se ajusta solo.",
        },
      },
    ],
  },
  {
    // 24-10: prijslijst inlezen met AI (edge function parse-price-list).
    id: "2026-10-24",
    date: "2026-10-24",
    title: { nl: "Je prijslijst in één keer", en: "Your price list in one go", es: "Tu lista de precios de una vez" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Nieuw bij Diensten: Prijslijst inlezen. Maak een foto van je prijslijst of kies een PDF, en Vellu zet alle behandelingen met prijs en tijd voor je klaar. Jij controleert de lijst en voegt alles in één keer toe.",
          en: "New under Services: Read price list. Take a photo of your price list or choose a PDF, and Vellu sets up every treatment with its price and time. You check the list and add everything at once.",
          es: "Nuevo en Servicios: Leer lista de precios. Haz una foto de tu lista de precios o elige un PDF, y Vellu prepara todos los tratamientos con precio y duración. Tú revisas la lista y lo añades todo de una vez.",
        },
      },
    ],
  },
  {
    // 19-10: een klant van Eydy boekte met "@gmail.vom" (Resend: Bounced) en
    // kreeg geen enkele mail; in Vellu stonden ~30 van zulke adressen. En bij
    // Get Niq'd Up ging de reviewmail uit vóór een verzette afspraak.
    id: "2026-10-19",
    date: "2026-10-19",
    title: { nl: "Minder gemiste mails", en: "Fewer missed emails", es: "Menos correos perdidos" },
    items: [
      {
        kind: "new", audience: ["owner", "staff"],
        text: {
          nl: "Tikfout in een e-mailadres, zoals gmail.vom of hotmial.com? Onder het e-mailveld staat nu \"Bedoelde je …@gmail.com?\"; één tik en het klopt. Op je boekingspagina, bij een nieuwe klant of afspraak en in de Kassa. Zo komen bevestigingen en herinneringen wél aan.",
          en: "A typo in an email address, like gmail.vom or hotmial.com? Below the email field you now see \"Did you mean …@gmail.com?\"; one tap fixes it. On your booking page, for a new client or appointment and in the Till. So confirmations and reminders do arrive.",
          es: "¿Un error en un correo, como gmail.vom o hotmial.com? Debajo del campo de correo ahora aparece \"¿Quisiste decir …@gmail.com?\"; un toque y queda bien. En tu página de reservas, al añadir un cliente o una cita y en la Caja. Así las confirmaciones y los recordatorios sí llegan.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Reviews: wordt een afspraak naar een latere datum verzet, dan krijgt de klant de reviewmail de dag na de nieuwe datum, ook als er voor de oude datum al een was verstuurd. Eerst kon de vraag \"Hoe was je bezoek?\" al komen vóór het echte bezoek.",
          en: "Reviews: when an appointment is moved to a later date, the client gets the review email the day after the new date, even if one already went out for the old date. Before, \"How was your visit?\" could arrive before the actual visit.",
          es: "Reseñas: si una cita se mueve a una fecha posterior, el cliente recibe el correo de reseña el día después de la nueva fecha, aunque ya se hubiera enviado uno para la fecha anterior. Antes, \"¿Cómo fue tu visita?\" podía llegar antes de la visita.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Boekingspagina: de reviews passen zich aan de breedte van het scherm aan. In een half scherm of op een tablet liep de tekst eerst uit de kaartjes, en op een telefoon bleven korte reviews op halve breedte staan.",
          en: "Booking page: reviews now adapt to the width of the screen. In a half-width window or on a tablet the text used to run out of the cards, and on a phone short reviews stayed at half width.",
          es: "Página de reservas: las reseñas ahora se adaptan al ancho de la pantalla. En una ventana a media pantalla o en una tableta el texto se salía de las tarjetas, y en un teléfono las reseñas cortas quedaban a medio ancho.",
        },
      },
    ],
  },
  {
    // TTNB 15-10: "Kon largu e por ta geldig na esun di loyalty card. Pero esun
    // di birthday no. E standard 1 maand." Verjaardagscode kreeg dezelfde keuze
    // als de stempelkaart (profiles.birthday_code_days).
    id: "2026-10-15",
    date: "2026-10-15",
    title: { nl: "Verjaardagscode: kies hoe lang hij geldig is", en: "Birthday code: choose how long it's valid", es: "Código de cumpleaños: elige cuánto tiempo vale" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Verjaardagsactie: bij \"Code geldig\" kies je nu zelf hoe lang een verjaardagscode geldig is, net als bij de stempelkaart: deze maand (zoals tot nu toe), 1, 2 of 3 maanden, of een eigen aantal dagen. Geldt voor nieuwe codes, in de verjaardagsmail en voor codes die je zelf maakt. De mail noemt nu ook de einddatum.",
          en: "Birthday codes: under \"Code valid for\" you now choose how long a birthday code is valid, just like the loyalty card: this month (as before), 1, 2 or 3 months, or your own number of days. Applies to new codes, in the birthday email and for codes you make yourself. The email now also shows the end date.",
          es: "Códigos de cumpleaños: en \"Código válido\" ahora eliges cuánto tiempo vale un código de cumpleaños, igual que con la tarjeta de fidelidad: este mes (como hasta ahora), 1, 2 o 3 meses, o tu propio número de días. Vale para códigos nuevos, en el correo de cumpleaños y para los códigos que creas tú. El correo ahora también muestra la fecha final.",
        },
      },
    ],
  },
  {
    // Bee Bare Aesthetics (Curaçao, stad "Willemstad") kreeg een kaart van
    // Willemstad in Noord-Brabant: de zoekterm had geen land. De optionele
    // opzegreden van dezelfde dag staat hier bewust niet in (helpt salons niet).
    id: "2026-10-14",
    date: "2026-10-14",
    title: { nl: "De kaart op je boekingspagina", en: "The map on your booking page", es: "El mapa en tu página de reservas" },
    items: [
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Boekingspagina: de kaart, de knop Open in Maps en de route na het boeken zoeken je adres nu met je land erbij. Een salon in Willemstad op Curaçao kwam eerst uit bij Willemstad in Nederland.",
          en: "Booking page: the map, the Open in Maps button and the directions after booking now look up your address together with your country. A salon in Willemstad on Curaçao used to land on Willemstad in the Netherlands.",
          es: "Página de reservas: el mapa, el botón Abrir en Maps y la ruta después de reservar ahora buscan tu dirección junto con tu país. Un salón en Willemstad, Curazao, aparecía antes en Willemstad, Países Bajos.",
        },
      },
    ],
  },
  {
    // Telefoonweergave (TTNB-screenshots 10/11-10): de naam van een optie
    // brak per woord af naast prijs en knoppen, en de categoriebalk op de
    // boekingspagina gebruikte maar een deel van de schermbreedte.
    id: "2026-10-11b",
    date: "2026-10-11",
    title: { nl: "Beter leesbaar op je telefoon", en: "Easier to read on your phone", es: "Más fácil de leer en tu teléfono" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Diensten: bij de opties en extra's van een dienst krijgt de naam nu de hele breedte; prijs en knoppen staan op je telefoon eronder.",
          en: "Services: the options and extras of a service now give the name the full width; on your phone the price and buttons sit below it.",
          es: "Servicios: en las opciones y extras de un servicio el nombre ahora usa todo el ancho; en tu teléfono el precio y los botones van debajo.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Boekingspagina: de balk met categorieën loopt op een telefoon nu van rand tot rand, zodat je klanten meer categorieën tegelijk zien.",
          en: "Booking page: on a phone the category bar now runs edge to edge, so your clients see more categories at once.",
          es: "Página de reservas: en un teléfono la barra de categorías ahora va de borde a borde, así tus clientes ven más categorías a la vez.",
        },
      },
    ],
  },
  {
    // My Whims and More (Bonaire) wilde een seizoensactie: 15% op vijf
    // gezichtsbehandelingen voor afspraken in november–januari. Een code gold
    // tot nu toe altijd voor alles en bleef geldig tot je hem uitzette.
    id: "2026-10-11",
    date: "2026-10-11",
    title: { nl: "Kortingscodes voor acties", en: "Discount codes for promotions", es: "Códigos de descuento para promociones" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Kortingscodes: je kunt een code nu beperken tot bepaalde behandelingen en tot afspraken in een periode, bijvoorbeeld 15% op je gezichtsbehandelingen voor afspraken in december. Klanten zien op je boekingspagina waar de code voor geldt, en daarbuiten wordt hij niet toegepast. Te vinden bij Instellingen, onder je kortingscodes: \"Beperken tot bepaalde behandelingen of een periode\".",
          en: "Discount codes: you can now limit a code to certain treatments and to appointments within a period, for example 15% off your facials for appointments in December. Clients see on your booking page what the code applies to, and it isn't applied outside that. Find it in Settings under your discount codes: \"Limit to certain treatments or a period\".",
          es: "Códigos de descuento: ahora puedes limitar un código a ciertos tratamientos y a citas dentro de un periodo, por ejemplo un 15% en tus faciales para citas en diciembre. Tus clientes ven en tu página de reservas para qué vale el código, y fuera de eso no se aplica. Lo encuentras en Ajustes, en tus códigos de descuento: \"Limitar a ciertos tratamientos o a un periodo\".",
        },
      },
    ],
  },
  {
    // De eigenaar wil niet dat een salon betaalt op het moment dat ze tijdens
    // de proef abonneert: "Nu abonneren" rekende meteen het volle maandbedrag
    // af. Nu legt ze alleen haar betaalgegevens vast en schrijven we pas af na
    // het einde van de proef.
    id: "2026-10-10",
    date: "2026-10-10",
    title: { nl: "Automatisch betalen na je proef", en: "Automatic payment after your trial", es: "Pago automático después de tu prueba" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Abonnement: tijdens je proefperiode kun je nu automatisch betalen na de proef aanzetten. Je legt alleen je betaalgegevens vast: met een creditcard wordt er niets afgeschreven, met iDEAL eenmalig €0,01. De eerste afschrijving is pas na het einde van je proef (de datum staat bij Abonnement), en tot je proef afloopt zet je het met één knop weer uit. Abonneren tijdens de proef rekent niet meer meteen af. Doe je niets, dan kies je na de proef gewoon zelf een plan.",
          en: "Subscription: during your trial you can now turn on automatic payment after the trial. You only save your payment details: with a credit card nothing is charged, with iDEAL a one-off €0.01. The first charge only comes after your trial ends (the date is shown under Subscription), and until your trial ends you can turn it off with one button. Subscribing during the trial no longer charges you straight away. If you do nothing, you simply choose a plan yourself after the trial.",
          es: "Suscripción: durante tu prueba ahora puedes activar el pago automático después de la prueba. Solo guardas tus datos de pago: con tarjeta de crédito no se cobra nada, con iDEAL una vez €0,01. El primer cobro llega después de que termine tu prueba (la fecha aparece en Suscripción), y hasta que termine tu prueba puedes desactivarlo con un botón. Suscribirte durante la prueba ya no te cobra al instante. Si no haces nada, eliges tú misma un plan después de la prueba.",
        },
      },
    ],
  },
  {
    // TTNB 09-10-2026: "e text nan ta overlap" — op een lege dag stonden
    // "Geen afspraken" en "10:00 – 17:00 vrij" over elkaar in de dagweergave.
    id: "2026-10-09",
    date: "2026-10-09",
    title: { nl: "Agenda: lege dag en extra's bewerken", en: "Calendar: empty day and editing extras", es: "Agenda: día vacío y editar extras" },
    items: [
      {
        // Esther 09-10: "It only happens when I edit the extras" — Junady:
        // 2 weken bijvullen (45) + Russian manicure (10) stond op €45.
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Afspraak bewerken: zet je een extra aan of uit op een behandeling die je verder niet wijzigt, dan gaat de prijs van die extra nu ook mee in de prijs van die behandeling. Voorheen klopte het totaal wel maar de prijs per behandeling niet. Extra's die al op de afspraak staan, staan bij het openen nu aangevinkt, zodat je ze niet per ongeluk dubbel rekent.",
          en: "Editing an appointment: if you turn an extra on or off for a treatment you otherwise leave unchanged, the extra's price now goes into that treatment's price too. Before, the total was right but the price per treatment was not. Extras already on the appointment are now ticked when you open it, so you don't charge them twice by accident.",
          es: "Editar una cita: si activas o quitas un extra en un tratamiento que no cambias, el precio del extra entra ahora también en el precio de ese tratamiento. Antes el total era correcto pero el precio por tratamiento no. Los extras que ya están en la cita aparecen marcados al abrirla, para que no los cobres dos veces por error.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Agenda, dagweergave: op een dag zonder afspraken stonden Geen afspraken en het vrije tijdvak over elkaar. De melding staat nu netjes boven het vrije tijdvak.",
          en: "Calendar, day view: on a day without appointments, No appointments and the free time slot overlapped. The message now sits neatly above the free slot.",
          es: "Agenda, vista diaria: en un día sin citas, No hay citas y el hueco libre se superponían. El mensaje aparece ahora encima del hueco libre.",
        },
      },
    ],
  },
  {
    // TTNB 06-10-2026: papieren kaarten lopen door tot ze vol zijn, pas dan
    // gaat een klant online sparen — met alleen de salondatum kreeg Orma
    // twee stempels die nog bij haar papieren kaart hoorden.
    id: "2026-10-06",
    date: "2026-10-06",
    title: { nl: "Stempelkaart: ingangsdatum per klant", en: "Loyalty card: start date per client", es: "Tarjeta de fidelidad: fecha de inicio por cliente" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Stempelkaart: op de klantkaart stel je per klant in vanaf welke dag haar kaart telt (Telt vanaf, met de knop Vanaf vandaag). Handig als je papieren kaarten gebruikt: zet de datum op de dag dat haar papieren kaart vol was, dan begint ze online op nul. Alleen bezoeken en codes vanaf die dag tellen; leeg betekent de salondatum uit Instellingen.",
          en: "Loyalty card: on the client card you now set per client from which day her card counts (Counts from, with the button From today). Useful if you use paper cards: set the date to the day her paper card was full and she starts online at zero. Only visits and codes from that day count; empty means the salon date from Settings.",
          es: "Tarjeta de fidelidad: en la ficha del cliente fijas por cliente desde qué día cuenta su tarjeta (Cuenta desde, con el botón Desde hoy). Útil si usas tarjetas de papel: pon el día en que se llenó su tarjeta de papel y empieza en línea desde cero. Solo cuentan las visitas y los códigos desde ese día; vacío significa la fecha del salón de Ajustes.",
        },
      },
    ],
  },
  {
    // Vervolg op "b" (vierde blok van die dag, daarom "d"): Curaçao is +599 9 en dan 7
    // cijfers. Een lokaal 7-cijferig nummer kreeg alleen 599 ervoor en miste
    // dus de 9. Raakt alleen salons op Curaçao (Mebeauty, Aura Glow).
    id: "2026-10-05d",
    date: "2026-10-05",
    title: { nl: "WhatsApp-nummers op Curaçao", en: "WhatsApp numbers on Curaçao", es: "Números de WhatsApp en Curazao" },
    items: [
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Curaçao: een nummer dat met alleen de 7 lokale cijfers is opgeslagen (510 1234) opent in WhatsApp nu het juiste nummer, +599 9 510 1234. Eerst viel de 9 weg en kwam je uit bij een nummer dat niet bestaat. Geldt voor de nummers van je klanten en voor het WhatsApp-nummer van je salon op de boekingspagina. De melding over mogelijke duplicates in de klantenlijst herkent 510 1234 en 9 510 1234 nu als hetzelfde nummer. Voor salons in andere landen verandert er niets.",
          en: "Curaçao: a number saved with only the 7 local digits (510 1234) now opens the right number in WhatsApp, +599 9 510 1234. The 9 used to be dropped, which led to a number that does not exist. Applies to your clients' numbers and to your salon's WhatsApp number on the booking page. The possible duplicates hint in the client list now sees 510 1234 and 9 510 1234 as the same number. For salons in other countries nothing changes.",
          es: "Curazao: un número guardado solo con las 7 cifras locales (510 1234) abre ahora en WhatsApp el número correcto, +599 9 510 1234. Antes se perdía el 9 y se abría un número que no existe. Vale para los números de tus clientas y para el número de WhatsApp de tu salón en la página de reservas. El aviso de posibles duplicados en la lista de clientes reconoce ahora 510 1234 y 9 510 1234 como el mismo número. Para los salones de otros países no cambia nada.",
        },
      },
      {
        kind: "fix", audience: ["staff"],
        text: {
          nl: "Curaçao: een klantnummer dat met alleen de 7 lokale cijfers is opgeslagen (510 1234) opent in WhatsApp nu het juiste nummer, +599 9 510 1234. Eerst viel de 9 weg. Voor salons in andere landen verandert er niets.",
          en: "Curaçao: a client number saved with only the 7 local digits (510 1234) now opens the right number in WhatsApp, +599 9 510 1234. The 9 used to be dropped. For salons in other countries nothing changes.",
          es: "Curazao: un número de clienta guardado solo con las 7 cifras locales (510 1234) abre ahora en WhatsApp el número correcto, +599 9 510 1234. Antes se perdía el 9. Para los salones de otros países no cambia nada.",
        },
      },
    ],
  },
  {
    // Review 05-10-2026 (derde blok van die dag, daarom "c"), twee mailfouten.
    // (1) Mails van Vellu over het abonnement gingen uit onder de salonnaam met
    // het adres van de eigenaar als antwoordadres: "antwoord gewoon op deze
    // mail" kwam in haar eigen inbox. (2) Annuleerde de salon, dan las de klant
    // "je afspraak is succesvol geannuleerd", alsof ze het zelf had gedaan.
    id: "2026-10-05c",
    date: "2026-10-05",
    title: { nl: "E-mails: afzender, antwoordadres en annuleren", en: "Emails: sender, reply address and cancelling", es: "Correos: remitente, dirección de respuesta y cancelaciones" },
    items: [
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Annuleer jij een afspraak in de agenda, dan stond in de mail aan de klant dat de afspraak succesvol geannuleerd was, alsof ze dat zelf had gedaan. Er staat nu dat jouw salon de afspraak heeft geannuleerd, met een knop om opnieuw te boeken. Zegt de klant zelf af via haar annuleerlink, dan krijgt ze gewoon de bevestiging van haar eigen annulering.",
          en: "When you cancel an appointment in the calendar, the email to the client said the appointment was successfully cancelled, as if she had done it herself. It now says your salon cancelled the appointment, with a button to book again. When the client cancels through her own cancel link, she still gets the confirmation of her own cancellation.",
          es: "Cuando cancelas una cita en la agenda, el correo a la clienta decía que la cita se había cancelado correctamente, como si lo hubiera hecho ella. Ahora dice que tu salón ha cancelado la cita, con un botón para reservar de nuevo. Si la clienta cancela con su propio enlace, recibe como siempre la confirmación de su cancelación.",
        },
      },
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Meldingen over een klant (nieuwe boeking, annulering, wachtlijst-aanmelding, vervallen reservering): antwoord je op zo'n mail, dan gaat je bericht nu rechtstreeks naar de klant. Eerder kwam je antwoord bij de salon zelf uit. Gaat je antwoord naar de klant, dan staat dat onderaan de mail.",
          en: "Notifications about a client (new booking, cancellation, waitlist request, expired reservation): when you reply to such an email, your message now goes straight to the client. Before, your reply ended up at the salon itself. When your reply goes to the client, the bottom of the email says so.",
          es: "Avisos sobre una clienta (nueva reserva, cancelación, solicitud de lista de espera, reserva caducada): si respondes a ese correo, tu mensaje llega ahora directamente a la clienta. Antes la respuesta llegaba al propio salón. Si tu respuesta va a la clienta, lo verás indicado al pie del correo.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Mails van Vellu over je abonnement of proefperiode (proef loopt af, verlengen, betaling mislukt, factuur) kwamen binnen onder de naam van je eigen salon, en een antwoord erop kwam in je eigen inbox terecht. Ze komen nu van Vellu, en je antwoord komt bij ons aan.",
          en: "Emails from Vellu about your subscription or trial (trial ending, renewal, failed payment, invoice) arrived under your own salon's name, and a reply landed in your own inbox. They now come from Vellu, and your reply reaches us.",
          es: "Los correos de Vellu sobre tu suscripción o tu prueba (fin de la prueba, renovación, pago fallido, factura) llegaban con el nombre de tu propio salón, y la respuesta acababa en tu propia bandeja. Ahora llegan de Vellu y tu respuesta nos llega a nosotros.",
        },
      },
    ],
  },
  {
    // Nazorg op de TTNB-melding van 05-10-2026 (zelfde dag, daarom "b"): alle
    // WhatsApp-knoppen van de SALON naar een klant nagelopen. Nummers zonder
    // landcode kregen altijd +31, het betaalverzoek zei bij een vooruitbetaling
    // "Bedankt voor je bezoek", en de herinnering zei altijd "morgen".
    id: "2026-10-05b",
    date: "2026-10-05",
    title: { nl: "WhatsApp-berichten aan klanten", en: "WhatsApp messages to clients", es: "Mensajes de WhatsApp a clientes" },
    items: [
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "WhatsApp naar een klant: een nummer zonder landcode krijgt nu de landcode van jouw salon (795 1501 op Bonaire wordt +599 795 1501). Eerst werd dat een Nederlands nummer. Geldt voor de afspraakkaart, de klantenlijst, de klantkaart, de wachtlijst, verjaardagscodes en het betaalverzoek bij Facturen.",
          en: "WhatsApp to a client: a number without a country code now gets your salon's country code (795 1501 on Bonaire becomes +599 795 1501). It used to become a Dutch number. Applies to the appointment card, the client list, the client card, the waitlist, birthday codes and the payment request under Invoices.",
          es: "WhatsApp a una clienta: un número sin prefijo de país recibe ahora el prefijo del país de tu salón (795 1501 en Bonaire pasa a ser +599 795 1501). Antes se convertía en un número neerlandés. Vale para la tarjeta de la cita, la lista de clientes, la ficha de la clienta, la lista de espera, los códigos de cumpleaños y la solicitud de pago en Facturas.",
        },
      },
      {
        kind: "fix", audience: ["staff"],
        text: {
          nl: "WhatsApp naar een klant: een nummer zonder landcode krijgt nu de landcode van de salon (795 1501 op Bonaire wordt +599 795 1501). Eerst werd dat een Nederlands nummer.",
          en: "WhatsApp to a client: a number without a country code now gets the salon's country code (795 1501 on Bonaire becomes +599 795 1501). It used to become a Dutch number.",
          es: "WhatsApp a una clienta: un número sin prefijo de país recibe ahora el prefijo del país del salón (795 1501 en Bonaire pasa a ser +599 795 1501). Antes se convertía en un número neerlandés.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Betaalverzoek via WhatsApp past nu bij het moment. Bij een reservering die op de vooruitbetaling wacht noemt de tekst de afspraak en het bedrag van de vooruitbetaling; bij een restbedrag staat wat er nog openstaat en wat al betaald is. Eerst stond er altijd Bedankt voor je bezoek met het totaalbedrag. Bij Facturen staat het bedrag nu in je eigen munt.",
          en: "The WhatsApp payment request now fits the moment. For a reservation waiting for its prepayment the text names the appointment and the prepayment amount; for a remainder it states what is still outstanding and what has been paid. It used to always say Thank you for visiting with the total. Under Invoices the amount is now in your own currency.",
          es: "La solicitud de pago por WhatsApp se ajusta ahora al momento. En una reserva pendiente del pago por adelantado, el texto menciona la cita y el importe del adelanto; en un resto, lo que queda por pagar y lo ya pagado. Antes siempre decía Gracias por tu visita con el importe total. En Facturas el importe aparece ahora en tu propia moneda.",
        },
      },
      {
        kind: "fix", audience: ["staff"],
        text: {
          nl: "WhatsApp-herinnering op de afspraakkaart: zegt nu vandaag, morgen of de datum voluit (eerst altijd morgen) en spreekt de klant aan met haar voornaam. Is de afspraak al begonnen of voorbij, dan staat alleen de aanhef klaar.",
          en: "WhatsApp reminder on the appointment card: it now says today, tomorrow or the full date (it used to always say tomorrow) and addresses the client by her first name. If the appointment has already started or passed, only the greeting is filled in.",
          es: "Recordatorio por WhatsApp en la tarjeta de la cita: ahora dice hoy, mañana o la fecha completa (antes siempre decía mañana) y se dirige a la clienta por su nombre de pila. Si la cita ya ha empezado o ha pasado, solo aparece el saludo.",
        },
      },
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Gebruik je Vellu in het Spaans, dan staan de WhatsApp-teksten voor bevestiging, betaalverzoek en herinnering nu ook in het Spaans (eerst Engels).",
          en: "If you use Vellu in Spanish, the WhatsApp texts for confirmation, payment request and reminder are now in Spanish too (they used to be English).",
          es: "Si usas Vellu en español, los textos de WhatsApp de confirmación, solicitud de pago y recordatorio ahora también están en español (antes salían en inglés).",
        },
      },
    ],
  },
  {
    // TTNB 05-10-2026: de WhatsApp-knop na het boeken liet de KLANT de
    // salontekst ("Hoi Firdaouss! Je afspraak is bevestigd") naar de salon
    // sturen; het leek alsof de salon haar eigen bevestiging kreeg.
    id: "2026-10-05",
    date: "2026-10-05",
    title: { nl: "WhatsApp-bericht na het boeken", en: "WhatsApp message after booking", es: "Mensaje de WhatsApp tras reservar" },
    items: [
      {
        kind: "fix", audience: ["owner", "staff"],
        text: {
          nl: "Boekingspagina: de WhatsApp-knop na het boeken stuurde jou een bericht dat klonk alsof jij het zelf had verstuurd (Hoi klant, je afspraak is bevestigd). De klant stuurt nu een bericht vanuit haar kant: Hoi salon, ik heb zojuist online een afspraak geboekt, met datum, tijd, behandeling, bedrag en haar naam. De knop heet nu Stuur de salon een WhatsApp. Jouw eigen WhatsApp-knop op de afspraakkaart is niet veranderd.",
          en: "Booking page: the WhatsApp button after booking sent you a message that read as if you had sent it yourself (Hi client, your appointment is confirmed). The client now sends a message from her side: Hi salon, I just booked an appointment online, with date, time, treatment, amount and her name. The button is now called Message the salon on WhatsApp. Your own WhatsApp button on the appointment card has not changed.",
          es: "Página de reservas: el botón de WhatsApp tras reservar te enviaba un mensaje que parecía escrito por ti (Hola cliente, tu cita está confirmada). Ahora la clienta envía un mensaje desde su lado: Hola salón, acabo de reservar una cita en línea, con fecha, hora, tratamiento, importe y su nombre. El botón se llama ahora Escribir al salón por WhatsApp. Tu propio botón de WhatsApp en la tarjeta de la cita no ha cambiado.",
        },
      },
    ],
  },
  {
    // Esther (TTNB) 30-09-2026: gedeelde boeking van €125 (€67 bij haar, €58
    // bij Lady) telde in de omzettegel bij allebei voor €125 mee, terwijl de
    // kaart wél het juiste deel toonde.
    id: "2026-09-30",
    date: "2026-09-30",
    title: { nl: "Omzet per medewerker bij een gedeelde boeking", en: "Revenue per team member on a shared booking", es: "Ingresos por miembro en una reserva compartida" },
    items: [
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Gedeelde boeking (twee stylistes op één afspraak): met een medewerker gekozen telden de omzettegels soms de hele boeking mee in plaats van alleen haar deel. Dat is rechtgezet op het dashboard, in de agenda, bij Facturen, in het omzetrapport en bij Team prestaties in Analytics. Daar telt nu ook de tweede stylist mee met haar eigen deel. Het omzetrapport van één medewerker toont bij zo'n boeking alleen haar behandeling, tijd en bedrag.",
          en: "Shared booking (two stylists on one appointment): with a team member selected, the revenue tiles sometimes counted the whole booking instead of only her part. This is fixed on the dashboard, in the calendar, under Invoices, in the revenue report and in Staff performance under Analytics, where the second stylist now also counts with her own part. The revenue report for one team member shows only her treatment, time and amount for such a booking.",
          es: "Reserva compartida (dos estilistas en una cita): con un miembro del equipo seleccionado, los ingresos contaban a veces la reserva entera en lugar de solo su parte. Corregido en el panel, la agenda, Facturas, el informe de ingresos y Rendimiento del personal en Analíticas, donde la segunda estilista cuenta ahora también con su parte. El informe de ingresos de un miembro muestra en esas reservas solo su tratamiento, hora e importe.",
        },
      },
      {
        // Esther 30-09: "Lady kan het maandrapport sturen, maar er staan mijn
        // gegevens in; kan het de gegevens gebruiken die zij voor de factuur
        // heeft ingevuld?"
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Omzetrapport van één medewerker: staat er onder Instellingen, Extra factuurprofielen een profiel met haar naam, dan gebruikt het rapport dat profiel voor het bedrijfsblok (adres, KVK, btw-id, IBAN) en haar eigen e-mailadres, net als op haar facturen. Zonder profiel blijven het de gegevens van de salon.",
          en: "Revenue report for one team member: if there is a profile with her name under Settings, Extra invoice profiles, the report uses that profile for the business block (address, CoC, VAT id, IBAN) and her own email address, just like her invoices. Without a profile it keeps the salon's details.",
          es: "Informe de ingresos de un miembro del equipo: si en Ajustes, Perfiles de factura adicionales hay un perfil con su nombre, el informe usa ese perfil para el bloque de empresa (dirección, registro, NIF-IVA, IBAN) y su propio correo, igual que en sus facturas. Sin perfil se mantienen los datos del salón.",
        },
      },
      {
        // Esther 30-09: "in de e-mail staan de extra's die ze heeft
        // toegevoegd, in de website niet".
        kind: "fix", audience: ["owner", "staff"],
        text: {
          nl: "Extra's staan nu ook in de app bij de behandeling, met een medewerker gekozen en op de afspraakkaart, net als in de boekingsmail. Voorbeeld: Nieuwe set BIAB + Gel x/Biab verlenging.",
          en: "Extras now also show in the app with the treatment, with a team member selected and on the appointment card, just like in the booking email. Example: Full set BIAB + Gel x/Biab extension.",
          es: "Los extras aparecen ahora también en la app junto al tratamiento, con un miembro seleccionado y en la tarjeta de la cita, igual que en el correo de reserva.",
        },
      },
      {
        // Esther 30-09: bewerkt de Excel en maakt er zelf een PDF van; die
        // viel in losse kolompagina's uiteen en de blokken stonden scheef.
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Omzetrapport als Excel: gemaakt om zelf te bewerken en af te drukken. Alles staat in één kolomindeling onder elkaar, liggend op één paginabreedte, met de kopregel en het paginanummer op elke pagina en lange behandelnamen over meerdere regels. Kerncijfers, belastingtabel en totalen zijn formules: pas je een bedrag aan, dan rekent alles mee, ook als je er daarna in Excel een PDF van maakt.",
          en: "Revenue report as Excel: built to edit and print yourself. Everything sits in one column layout, landscape on one page width, with the header row and page number on every page and long treatment names wrapped over several lines. Key figures, tax table and totals are formulas: change an amount and everything recalculates, also when you then save it as PDF from Excel.",
          es: "Informe de ingresos en Excel: pensado para editarlo e imprimirlo tú misma. Todo va en una sola disposición de columnas, apaisado en un ancho de página, con la fila de encabezado y el número de página en cada hoja y los nombres largos de tratamientos en varias líneas. Cifras clave, tabla de impuestos y totales son fórmulas: cambia un importe y todo se recalcula, también al guardarlo después como PDF desde Excel.",
        },
      },
      {
        kind: "fix", audience: ["staff"],
        text: {
          nl: "Gedeelde boeking met een collega: je omzet van vandaag, de balk boven je agenda, je factuurtegels en je omzetrapport tellen nu alleen jouw deel, ook bij oudere boekingen.",
          en: "Shared booking with a colleague: today's revenue, the bar above your calendar, your invoice tiles and your revenue report now count only your part, also for older bookings.",
          es: "Reserva compartida con una compañera: tus ingresos de hoy, la barra sobre tu agenda, tus tarjetas de facturas y tu informe de ingresos cuentan ahora solo tu parte, también en reservas antiguas.",
        },
      },
    ],
  },
  {
    // Klantenrekening (25-09-2026). My Whims and More (Bonaire) vroeg in het
    // Papiaments of ze een betaling "in standby" kon zetten, zoals in haar
    // oude Sara Salon: een lijst "te ontvangen" per klant met totaal en
    // ouderdom. Faisal: "bouw die drie er ook bij" + "het moet zijn voor bij
    // de kassa als ze ook gewoon een product verkopen".
    id: "2026-09-25",
    date: "2026-09-25",
    title: { nl: "Op rekening verkopen en klantenrekening", en: "Selling on account and client accounts", es: "Ventas a cuenta y cuenta de cliente" },
    items: [
      {
        // Faisal 25-09 (screenshot Esther): "haal die payment request afterwards
        // weg want het is eigenlijk hetzelfde als pay at appointment".
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Boekingspagina: de keuze Betaalverzoek na afloop is weg, die kwam op hetzelfde neer als Betalen bij afspraak. Klanten kiezen nu Betalen bij afspraak of, als je dat aanbiedt, Vooruitbetalen. Een betaalverzoek stuur je zelf: rond de afspraak af met Later / factuur (of kies in de Kassa Betaalverzoek of Op rekening) en stuur de factuur. Die krijgt dan het betaalblok met QR en betaalknop, en de post staat onder Nog te ontvangen.",
          en: "Booking page: the option Payment request afterwards is gone, it came down to the same thing as Pay at appointment. Clients now choose Pay at appointment or, if you offer it, Pay in advance. You send a payment request yourself: complete the appointment with Later / invoice (or pick Payment request or On account in the till) and send the invoice. It then carries the pay block with QR and pay button, and the item shows under Still to receive.",
          es: "Página de reservas: la opción Solicitud de pago después ha desaparecido, venía a ser lo mismo que Pagar en la cita. Los clientes eligen ahora Pagar en la cita o, si lo ofreces, Pagar por adelantado. La solicitud de pago la envías tú: finaliza la cita con Después / factura (o elige Solicitud de pago o A cuenta en la caja) y envía la factura. Esta lleva entonces el bloque de pago con QR y botón, y la partida aparece en Por cobrar.",
        },
      },
      {
        // Faisal 25-09 na de ABN AMRO-foto: "geef gewoon aan dat ze de IBAN
        // kunnen kopiëren als de QR niet werkt" — geen bank bij naam.
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Betaalblok: onder de QR-code staat nu in de mail en op de boekingspagina dat een klant het IBAN gewoon kan kopiëren als de QR niet werkt in haar bank-app. Op de boekingspagina staat daarvoor een knop Kopieer IBAN naast het rekeningnummer.",
          en: "Pay block: under the QR code, the email and the booking page now say that a client can simply copy the IBAN if the QR does not work in her banking app. The booking page has a Copy IBAN button next to the account number for that.",
          es: "Bloque de pago: debajo del código QR, el correo y la página de reservas indican ahora que el cliente puede copiar el IBAN si el QR no funciona en su app bancaria. En la página de reservas hay un botón Copiar IBAN junto al número de cuenta.",
        },
      },
      {
        // Gevonden 25-09 tijdens de test op TTNB: het effect dat bij een
        // datumwissel de tijd wist, wiste ook de tijd die "Kies" net had gezet.
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Boekingspagina: de knop Kies op de kaart Eerstvolgende plek zette wel de dag maar niet de tijd zodra die plek niet vandaag was, zodat klanten alsnog een tijd moesten aantikken. Nu kiest één tik dag én tijd.",
          en: "Booking page: the Pick button on the Next available card set the day but not the time whenever that slot was not today, so clients still had to tap a time. One tap now picks day and time.",
          es: "Página de reservas: el botón Elegir de la tarjeta Próxima disponibilidad fijaba el día pero no la hora cuando esa cita no era hoy, así que los clientes aún tenían que tocar una hora. Ahora un toque elige día y hora.",
        },
      },
      {
        kind: "improved", audience: ["staff"],
        text: {
          nl: "Voltooid met Later / factuur: de factuurmail krijgt nu altijd het betaalblok (QR en betaalknop) voor het openstaande bedrag. De keuze Betaalverzoek na afloop op de boekingspagina is weg; klanten kiezen Betalen bij afspraak of Vooruitbetalen.",
          en: "Completed with Later / invoice: the invoice email now always carries the pay block (QR and pay button) for the open amount. The option Payment request afterwards on the booking page is gone; clients choose Pay at appointment or Pay in advance.",
          es: "Finalizada con Después / factura: el correo de la factura lleva ahora siempre el bloque de pago (QR y botón) por el importe pendiente. La opción Solicitud de pago después ha desaparecido de la página de reservas; los clientes eligen Pagar en la cita o Pagar por adelantado.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Kassa: naast Pin, Contant en Betaalverzoek staat nu Op rekening. De klant betaalt later; kies een klant met e-mailadres (typen zoekt in je klantenlijst), de factuur gaat direct mee en de verkoop blijft open staan tot je de betaling registreert. Op de bon staat Op rekening.",
          en: "Till: next to Card, Cash and Payment request there is now On account. The client pays later; pick a client with an email address (typing searches your client list), the invoice goes out right away and the sale stays open until you record the payment. The receipt says On account.",
          es: "Caja: junto a Tarjeta, Efectivo y Solicitud de pago ahora está A cuenta. El cliente paga después; elige un cliente con correo (al escribir buscas en tu lista), la factura sale al momento y la venta queda pendiente hasta que registres el pago. En el recibo pone A cuenta.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Facturen: nieuwe tegel en tab Nog te ontvangen met alles wat klanten nog moeten betalen (op rekening, betaalverzoeken en afspraken met Later / factuur), per klant opgeteld met het aantal posten en hoe oud de oudste is. Tik op een klant om alleen die posten te zien. Op de klantkaart onder Klanten zie je hetzelfde bedrag.",
          en: "Invoices: new tile and tab Still to receive with everything clients still owe (on account, payment requests and appointments with Later / invoice), totalled per client with the number of items and the age of the oldest. Tap a client to see only their items. The client card under Clients shows the same amount.",
          es: "Facturas: nueva tarjeta y pestaña Por cobrar con todo lo que los clientes aún deben (a cuenta, solicitudes de pago y citas con Después / factura), sumado por cliente con el número de partidas y la antigüedad de la más antigua. Toca un cliente para ver solo sus partidas. La ficha del cliente muestra el mismo importe.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Betaling ontvangen: bij een open post kies je bedrag, betaalwijze en datum, ook een deel. Wat er nog open staat blijft zichtbaar, elke betaling staat in de historie, en contant geld telt in het kasboek op de dag dat je het ontvangt.",
          en: "Payment received: on an open item you choose amount, payment method and date, partial payments included. What is still open stays visible, every payment is in the history, and cash counts in the cash book on the day you receive it.",
          es: "Pago recibido: en una partida pendiente eliges importe, forma de pago y fecha, también parcial. Lo que queda pendiente sigue visible, cada pago queda en el historial y el efectivo cuenta en el libro de caja el día que lo recibes.",
        },
      },
      {
        // Esther/TTNB 25-09: "als het Lady's klant is die vooruitbetaalt, moet
        // het naar Lady's rekening".
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Vooruitbetalen per teamlid: heeft een teamlid eigen betaalgegevens (jij vult ze in bij Instellingen, Team, Bewerk, of zij in haar eigen app), dan gaat een vooruitbetaling voor een afspraak bij haar naar haar rekening. De boekingspagina, de bevestigingsmail, de herinnering en de WhatsApp-knop noemen dan haar IBAN of betaallink. Bij twee stylistes op een boeking, of zonder eigen gegevens, blijft het de rekening van de salon.",
          en: "Prepayment per team member: if a team member has her own payment details (you fill them in under Settings, Team, Edit, or she does in her own app), a prepayment for an appointment with her goes to her account. The booking page, the confirmation email, the reminder and the WhatsApp button then show her IBAN or payment link. With two stylists on one booking, or without her own details, it stays the salon's account.",
          es: "Pago por adelantado por miembro del equipo: si un miembro del equipo tiene sus propios datos de pago (los rellenas tú en Ajustes, Equipo, Editar, o ella en su app), el pago por adelantado de una cita con ella va a su cuenta. La página de reservas, el correo de confirmación, el recordatorio y el botón de WhatsApp muestran entonces su IBAN o enlace de pago. Con dos estilistas en una reserva, o sin datos propios, sigue siendo la cuenta del salón.",
        },
      },
      {
        // Esther/TTNB 25-09: "can I also change how many days they have to pay?"
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Vooruitbetalen: de betaaltermijn stel je nu zelf in, onder de schakelaar bij Instellingen, Salon, Betaalverzoeken: 12 uur, 24 uur, 2 dagen, 3 dagen of 1 week vanaf het boeken. De termijn blijft altijd uiterlijk 2 uur vóór de afspraak, zodat je de betaling nog kunt zien.",
          en: "Paying in advance: you now set the payment deadline yourself, under the toggle in Settings, Salon, Payment requests: 12 hours, 24 hours, 2 days, 3 days or 1 week from the moment of booking. The deadline always stays at the latest 2 hours before the appointment, so you can still see the payment.",
          es: "Pago por adelantado: ahora fijas tú el plazo de pago, bajo el interruptor en Ajustes, Salón, Solicitudes de pago: 12 horas, 24 horas, 2 días, 3 días o 1 semana desde la reserva. El plazo siempre queda como máximo 2 horas antes de la cita, para que puedas ver el pago.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Klanten: vink Zakelijke klant aan voor een bedrijf of instelling, met contactpersoon. Zakelijke klanten staan bovenaan in de klantkiezer van de Kassa, met een label Zakelijk.",
          en: "Clients: tick Business client for a company or institution, with a contact person. Business clients appear at the top of the till's client picker with a Business label.",
          es: "Clientes: marca Cliente empresa para un negocio o institución, con persona de contacto. Los clientes empresa aparecen arriba en el selector de la Caja con la etiqueta Empresa.",
        },
      },
    ],
  },
  {
    // Faisal 24-09-2026: liever de ISO-code "XCG" dan het CBCS-symbool "Cg" —
    // eenduidig voor klanten, banken en boekhouders. Alleen zichtbaar voor
    // salons op Curaçao en Sint Maarten; de rest ziet geen verschil.
    id: "2026-09-24",
    date: "2026-09-24",
    title: { nl: "Bedragen met een komma, en XCG voor Curaçao", en: "Amounts with a decimal comma, and XCG for Curaçao", es: "Importes con coma decimal y XCG para Curazao" },
    items: [
      {
        // Faisal 24-09-2026: "not just aura glows i want every where to have
        // a , instead of a ." — élke munt, élke plek (shared.jsx fmtAmt).
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Bedragen staan nu overal met een komma als decimaalteken: €45,00, $45,00, Afl. 45,00 en XCG 45,00 in plaats van 45.00. Dat geldt voor de boekingspagina, het dashboard, de medewerkers-app, bonnen, facturen, PDF-rapporten, e-mails en WhatsApp-berichten. In Excel-bestanden bepaalt je eigen Excel-instelling hoe getallen worden getoond.",
          en: "Amounts now use a decimal comma everywhere: €45,00, $45,00, Afl. 45,00 and XCG 45,00 instead of 45.00. This applies to the booking page, the dashboard, the staff app, receipts, invoices, PDF reports, emails and WhatsApp messages. In Excel files your own Excel settings decide how numbers are shown.",
          es: "Los importes usan ahora coma decimal en todas partes: €45,00, $45,00, Afl. 45,00 y XCG 45,00 en lugar de 45.00. Se aplica a la página de reservas, el panel, la app del equipo, los recibos, las facturas, los informes PDF, los correos y los mensajes de WhatsApp. En los archivos de Excel, tu propia configuración de Excel decide cómo se muestran los números.",
        },
      },
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Curaçao en Sint Maarten: bedragen tonen nu de ISO-code XCG (XCG 45,00) in plaats van Cg. XCG is de Caribische gulden, die in 2025 de Antilliaanse gulden (NAf) een op een verving. Voor salons in andere landen verandert het symbool niet.",
          en: "Curaçao and Sint Maarten: amounts now show the ISO code XCG (XCG 45,00) instead of Cg. XCG is the Caribbean guilder, which replaced the Antillean guilder (NAf) one to one in 2025. For salons in other countries the symbol does not change.",
          es: "Curazao y San Martín: los importes muestran ahora el código ISO XCG (XCG 45,00) en lugar de Cg. XCG es el florín caribeño, que en 2025 sustituyó al florín antillano (NAf) uno a uno. Para los salones de otros países el símbolo no cambia.",
        },
      },
    ],
  },
  {
    // Belastingtarief buiten NL (23-09-2026): bij het aanmelden ging het land
    // mee maar het tarief bleef op de NL-standaard van 21 staan (Mebeauty.nails
    // op Curaçao, Brilliant Beauty op Bonaire). Kolom mag nu leeg zijn = landtarief.
    id: "2026-09-23",
    date: "2026-09-23",
    title: { nl: "Excel-omzetrapport en belastingtarief buiten Nederland", en: "Excel revenue report and tax rate outside the Netherlands", es: "Informe de ingresos en Excel y tipo impositivo fuera de los Países Bajos" },
    items: [
      {
        // Esther (TTNB) via Faisal 23-09: "datum, klant, dienst en hoeveel ze
        // betaald hebben, net als in de pdf — in jouw excel staat alleen het totaal".
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Excel-rapporten: het eerste werkblad is nu net zo volledig als de PDF. Omzetrapport: onder de kerncijfers elke afspraak (datum, tijd, klant, behandeling, medewerker, betaalwijze, factuurnummer, bedrag) met per regel netto en btw. Verkooprapport van de Kassa: per product, betaalwijzen, belasting, per dag en elke transactie. Kasboek: per dag, alle mutaties en de contante betalingen. De losse tabbladen blijven er voor sorteren en filteren.",
          en: "Excel reports: the first sheet is now as complete as the PDF. Revenue report: every appointment below the key figures (date, time, client, service, staff member, payment method, invoice number, amount) with net and tax per row. Sales report in the Sales tab: per product, payment methods, tax, per day and every transaction. Cash book: per day, all movements and the cash payments. The separate tabs stay for sorting and filtering.",
          es: "Informes en Excel: la primera hoja es ahora tan completa como el PDF. Informe de ingresos: cada cita debajo de las cifras clave (fecha, hora, cliente, servicio, miembro del equipo, forma de pago, número de factura, importe) con neto e impuesto por línea. Informe de ventas de la Caja: por producto, formas de pago, impuestos, por día y cada transacción. Libro de caja: por día, todos los movimientos y los pagos en efectivo. Las pestañas separadas siguen ahí para ordenar y filtrar.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Instellingen, Salon, Belasting: buiten Nederland begon het tarief op behandelingen op 21%, het Nederlandse btw-tarief. Het staat nu op het tarief van je eiland (Bonaire 6%, Aruba 7%) en op Curaçao blijft het leeg tot je invult wat je boekhouder opgeeft. Stond je tarief al goed, dan verandert er niets.",
          en: "Settings, Salon, Tax: outside the Netherlands the rate on treatments started at 21%, the Dutch VAT rate. It now starts at your island's rate (Bonaire 6%, Aruba 7%) and on Curaçao it stays empty until you enter what your accountant tells you. If your rate was already right, nothing changes.",
          es: "Ajustes, Salón, Impuestos: fuera de los Países Bajos el tipo sobre tratamientos empezaba en el 21%, el IVA neerlandés. Ahora empieza en el tipo de tu isla (Bonaire 6%, Aruba 7%) y en Curazao queda vacío hasta que introduzcas lo que te indique tu contable. Si tu tipo ya era correcto, no cambia nada.",
        },
      },
    ],
  },
  {
    // Rapporten ook als Excel (Faisal 22-09-2026: "can all the pdf reports be
    // downloaded as excel files too?"). Zelfde cijfers als de PDF (één rekenlaag).
    id: "2026-09-22",
    date: "2026-09-22",
    title: { nl: "Excel-rapporten, wisselgeld en een kasboek", en: "Excel reports, change and a cash book", es: "Informes en Excel, cambio y libro de caja" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Kasboek in de Kassa, onder het dagoverzicht: zet aan het begin van de dag het beginsaldo (Vellu stelt de laatste telling voor), boek kas in en kas uit met een reden (wisselgeld gehaald, bloemen, naar de bank), en tel aan het eind de la. Contante verkopen tellen vanzelf mee: wat de klant geeft staat als kas in, het wisselgeld als kas uit. Je ziet wat er in de la hoort te zitten en na het tellen het kasverschil. Per dag terug te bladeren, en te exporteren als PDF of Excel per dag, maand, kwartaal of jaar: per dag een regel met beginsaldo, contant ontvangen, wisselgeld, contant verkocht (netto), stortingen, opnames, verwacht, geteld en verschil, plus alle mutaties en contante betalingen.",
          en: "Cash book in Sales, below the day overview: set the opening float at the start of the day (Vellu suggests the last count), log cash in and cash out with a reason (change from the bank, flowers, to the bank), and count the drawer at the end. Cash sales are included automatically: what the client hands you shows as cash in, the change as cash out. You see what should be in the drawer and, after counting, the difference. Browse back per day, and export as PDF or Excel per day, month, quarter or year: one line per day with opening float, cash received, change, cash sales (net), deposits, withdrawals, expected, counted and difference, plus every movement and cash payment.",
          es: "Libro de caja en la Caja, debajo del resumen del día: fija el saldo inicial al empezar (Vellu sugiere el último recuento), registra entradas y salidas con un motivo (cambio del banco, flores, al banco) y cuenta la caja al final. Las ventas en efectivo se incluyen solas: lo que entrega el cliente aparece como entrada, el cambio como salida. Ves lo que debería haber en la caja y, tras contar, la diferencia. Se puede consultar por día y exportar en PDF o Excel por día, mes, trimestre o año: una línea por día con saldo inicial, efectivo recibido, cambio, ventas en efectivo (neto), depósitos, retiradas, esperado, contado y diferencia, más todos los movimientos y pagos en efectivo.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Kassa, contant afrekenen: vul in wat de klant geeft (kassa in) en Vellu rekent het wisselgeld uit (kassa uit). Met snelknoppen voor gepast en de eerstvolgende ronde bedragen. Is het te weinig, dan zie je dat meteen en kun je niet afrekenen. Het wisselgeld staat groot in de bevestiging en op de bon. Niets invullen betekent gepast betaald.",
          en: "Sales, paying cash: enter what the client hands you (cash in) and Vellu works out the change (cash out). Quick buttons for the exact amount and the next round amounts. If it is too little you see it straight away and cannot check out. The change is shown large in the confirmation and on the receipt. Leaving it empty means paid exactly.",
          es: "Caja, pago en efectivo: introduce lo que te da el cliente (entra en caja) y Vellu calcula el cambio (sale de caja). Con botones rápidos para el importe exacto y los siguientes importes redondos. Si es poco lo ves al momento y no puedes cobrar. El cambio aparece en grande en la confirmación y en el recibo. Dejarlo vacío significa pago exacto.",
        },
      },
      {
        kind: "new", audience: ["owner", "staff"],
        text: {
          nl: "Het omzetrapport (Facturen) en het verkooprapport van de Kassa kun je nu ook als Excel-bestand downloaden, naast de PDF. Bij Facturen staat een knop Download Excel naast Download PDF; in de Kassa kies je met de schakelaar PDF of Excel en tik je daarna op Dag, Maand, Kwartaal of Jaar. Het Excel-bestand bevat dezelfde cijfers als de PDF, met echte bedragen en datums om zelf mee te rekenen, te sorteren en te filteren: een samenvatting met de belasting per tarief, en per regel elke afspraak of verkoop.",
          en: "The revenue report (Invoices) and the sales report in the Sales tab can now be downloaded as an Excel file as well as a PDF. Under Invoices there is a Download Excel button next to Download PDF; in Sales you pick PDF or Excel with the switch and then tap Day, Month, Quarter or Year. The Excel file holds the same figures as the PDF, with real amounts and dates you can calculate with, sort and filter: a summary with tax per rate, and every appointment or sale as its own row.",
          es: "El informe de ingresos (Facturas) y el informe de ventas de la Caja ahora también se pueden descargar como archivo de Excel, además del PDF. En Facturas hay un botón Descargar Excel junto a Descargar PDF; en la Caja eliges PDF o Excel con el interruptor y luego tocas Día, Mes, Trimestre o Año. El archivo de Excel contiene las mismas cifras que el PDF, con importes y fechas reales para calcular, ordenar y filtrar: un resumen con el impuesto por tipo, y cada cita o venta en su propia fila.",
        },
      },
    ],
  },
  {
    // Schuifbalken in het hele dashboard + Kassa, Klanten en Facturen (alle drie
    // eerst 6) met Toon meer. Eigen id, zelfde reden als …b. Was kort …c (alleen
    // kassa), …d (klanten nog op 8) en …e (zonder facturen): telkens
    // samengevoegd, zodat wie vandaag nog niet keek één blok ziet, en de tekst
    // klopt met wat er nu staat.
    id: "2026-09-21f",
    date: "2026-09-21",
    title: { nl: "Schuifbalken in het hele dashboard", en: "Scroll bars across the dashboard", es: "Barras de desplazamiento en todo el panel" },
    items: [
      {
        kind: "new", audience: ["owner", "staff"],
        text: {
          nl: "Op de computer heeft het hele dashboard nu schuifbalken waar iets schuift: rechts in beeld op lange pagina's zoals Facturen, Analytics en Instellingen, en in vensters en lijsten die langer zijn dan het scherm, zoals de klantkaart. Je kunt de balk slepen en hoeft niet meer alles met het muiswiel te doen. Op de telefoon verandert er niets: daar veeg je gewoon.",
          en: "On a computer the whole dashboard now has scroll bars wherever something scrolls: at the right of the screen on long pages such as Invoices, Analytics and Settings, and inside windows and lists that are taller than the screen, such as the client card. You can drag the bar instead of doing everything with the mouse wheel. Nothing changes on a phone: there you simply swipe.",
          es: "En el ordenador, todo el panel tiene ahora barras de desplazamiento donde algo se desplaza: a la derecha de la pantalla en páginas largas como Facturas, Analítica y Ajustes, y dentro de ventanas y listas más altas que la pantalla, como la ficha del cliente. Puedes arrastrar la barra en lugar de hacerlo todo con la rueda del ratón. En el móvil no cambia nada: ahí simplemente deslizas.",
        },
      },
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Facturen: de lijst toont eerst 6 facturen, met Toon meer (25 erbij), Toon alles en Toon minder eronder. Voorheen waren het er 10 en daarna in één keer alles. Op de computer schuift de uitgeklapte lijst binnen een eigen vak met een schuifbalk. Zoeken en de tabbladen Alles, Open, Verstuurd en Verborgen werken zoals altijd.",
          en: "Invoices: the list shows 6 invoices first, with Show more (25 at a time), Show all and Show less below it. It used to be 10 and then everything at once. On a computer the expanded list scrolls inside its own box with a scroll bar. Search and the All, Open, Sent and Hidden tabs work as before.",
          es: "Facturas: la lista muestra primero 6 facturas, con Mostrar más (25 cada vez), Mostrar todo y Mostrar menos debajo. Antes eran 10 y luego todo de golpe. En el ordenador, la lista desplegada se desplaza dentro de su propio recuadro con una barra de desplazamiento. La búsqueda y las pestañas Todo, Abiertas, Enviadas y Ocultas funcionan como siempre.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Klanten: de lijst toont eerst 6 klanten, met Toon meer, Toon alles en Toon minder eronder. Op de computer schuift de uitgeklapte lijst binnen een eigen vak met een schuifbalk, zodat je niet meer eindeloos met het muiswiel hoeft te scrollen. Op de telefoon veeg je gewoon door. Zoeken op naam, e-mail of telefoon blijft het snelst, en een klant die je net toevoegt blijft in beeld.",
          en: "Clients: the list shows 6 clients first, with Show more, Show all and Show less below it. On a computer the expanded list scrolls inside its own box with a scroll bar, so no more endless scrolling with the mouse wheel. On a phone you simply swipe. Searching by name, email or phone stays the quickest way, and a client you just added stays in view.",
          es: "Clientes: la lista muestra primero 6 clientes, con Mostrar más, Mostrar todo y Mostrar menos debajo. En el ordenador, la lista desplegada se desplaza dentro de su propio recuadro con una barra de desplazamiento, así que se acabó girar la rueda del ratón sin fin. En el móvil simplemente deslizas. Buscar por nombre, correo o teléfono sigue siendo lo más rápido, y un cliente que acabas de añadir queda a la vista.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Kassa: het productraster toont eerst 6 producten, met Toon meer, Toon alles en Toon minder eronder. Klap je het uit, dan schuift het raster binnen een eigen vak met een schuifbalk. Kadobon, dagoverzicht, rapporten en het afrekenen blijven daardoor in beeld, ook met een lange productlijst. Zoeken of scannen blijft het snelst, en wat al in de bon zit blijft altijd zichtbaar. Hetzelfde geldt voor het venster Product verkopen bij een afspraak.",
          en: "Sales: the product grid shows 6 products first, with Show more, Show all and Show less below it. Once expanded, the grid scrolls inside its own box with a scroll bar. Gift card, daily overview, reports and the checkout stay in view, even with a long product list. Searching or scanning stays the quickest way, and whatever is already in the basket always stays visible. The same goes for the Sell a product window on an appointment.",
          es: "Caja: la cuadrícula muestra primero 6 productos, con Mostrar más, Mostrar todo y Mostrar menos debajo. Al desplegarla, la cuadrícula se desplaza dentro de su propio recuadro con una barra de desplazamiento. Así la tarjeta regalo, el resumen del día, los informes y el cobro siguen a la vista, también con una lista larga. Buscar o escanear sigue siendo lo más rápido, y lo que ya está en el tique siempre queda visible. Lo mismo vale para la ventana Vender un producto de una cita.",
        },
      },
    ],
  },
  {
    // Oogje bovenaan de productenlijst. Eigen id (…b): het blok van eerder
    // vandaag is door de meeste salons al gezien, en gezien = per id.
    id: "2026-09-21b",
    date: "2026-09-21",
    title: { nl: "Alle producten in één keer alleen aan de balie", en: "All products counter only in one go", es: "Todos los productos solo en el mostrador de una vez" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Instellingen → Diensten & producten: met het oogje bovenaan de productenlijst zet je alle producten in één keer op alleen aan de balie. Ze verdwijnen dan van je boekingspagina, maar blijven gewoon in je kassa staan. Nog een keer tikken zet ze weer online. Zoek je eerst, bijvoorbeeld op een leverancier, dan geldt het alleen voor de gevonden producten. Per product kan het nog steeds met het oogje in de rij.",
          en: "Settings → Services & products: the eye at the top of the product list sets all products to counter only in one go. They disappear from your booking page but stay in your till. Tap it again to put them back online. Search first, for example by supplier, and it only applies to the products found. Per product it still works with the eye in the row.",
          es: "Ajustes → Servicios y productos: con el ojo de arriba de la lista de productos pones todos los productos como solo de mostrador de una vez. Desaparecen de tu página de reservas, pero siguen en tu caja. Tócalo otra vez para volver a mostrarlos online. Si buscas primero, por ejemplo por proveedor, solo se aplica a los productos encontrados. Por producto sigue funcionando con el ojo de la fila.",
        },
      },
    ],
  },
  {
    // Referral-actie 21-09 t/m 05-10-2026 (referral_promos). Na de einddatum
    // mag dit blok blijven staan: het noemt de datum zelf.
    id: "2026-09-21",
    date: "2026-09-21",
    title: { nl: "Actie: 1 maand gratis voor jullie allebei", en: "Offer: 1 month free for both of you", es: "Promoción: 1 mes gratis para las dos" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Tot en met 5 oktober: meldt iemand zich aan met jouw uitnodigingscode, dan krijgen jullie allebei 1 maand Vellu gratis in plaats van 2 weken. Jij krijgt de maand als tegoed, verrekend bij je volgende afschrijving; de nieuwe salon begint met 1 maand gratis in plaats van 2 weken. Zo vaak als je iemand uitnodigt. Bovenaan je dashboard staat een kaart met een WhatsApp-knop en een kant-en-klaar bericht.",
          en: "Until 5 October: if someone signs up using your referral code, you both get 1 month of Vellu free instead of 2 weeks. You get the month as credit, settled at your next payment; the new salon starts with 1 month free instead of 2 weeks. As often as you invite someone. At the top of your dashboard there is a card with a WhatsApp button and a ready-made message.",
          es: "Hasta el 5 de octubre: si alguien se registra con tu código de invitación, ambos recibís 1 mes de Vellu gratis en lugar de 2 semanas. Tú recibes el mes como crédito, que se descuenta en tu próximo cobro; el nuevo salón empieza con 1 mes gratis en lugar de 2 semanas. Tantas veces como invites a alguien. Arriba en tu panel hay una tarjeta con un botón de WhatsApp y un mensaje ya preparado.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Instellingen → Diensten & producten: de productenlijst toont eerst 5 producten, met Toon meer, Toon alles en Toon minder eronder. Zoeken blijft het snelst bij een lange lijst. De kopjes Inkoop, Verkoop en Voorraad staan nu recht boven hun kolom.",
          en: "Settings → Services & products: the product list shows 5 products first, with Show more, Show all and Show less below it. Searching stays the quickest way in a long list. The Cost, Sale and Stock headings now sit right above their columns.",
          es: "Ajustes → Servicios y productos: la lista de productos muestra primero 5, con Mostrar más, Mostrar todo y Mostrar menos debajo. Buscar sigue siendo lo más rápido en una lista larga. Los títulos Compra, Venta y Existencias están ahora justo encima de su columna.",
        },
      },
    ],
  },
  {
    id: "2026-09-17",
    date: "2026-09-17",
    title: { nl: "Boekingspagina opent bovenaan", en: "Booking page opens at the top", es: "La página de reservas se abre arriba" },
    items: [
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Agenda, dagweergave: een geblokkeerde dag of geblokkeerde uren zijn nu een duidelijk grijs gearceerd vlak in plaats van bijna doorzichtig. Afspraken die er al stonden blijven er gewoon leesbaar bovenop staan.",
          en: "Calendar, day view: a blocked day or blocked hours are now a clear grey hatched area instead of almost transparent. Appointments that were already there stay readable on top of it.",
          es: "Agenda, vista de día: un día bloqueado o unas horas bloqueadas son ahora una zona gris rayada bien visible, en lugar de casi transparente. Las citas que ya estaban siguen leyéndose bien encima.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Afspraak verplaatsen op de iPhone: het veld Nieuwe tijd stak rechts uit het venster. Het is nu even breed als het datumveld.",
          en: "Reschedule appointment on iPhone: the New time field stuck out of the window on the right. It is now the same width as the date field.",
          es: "Reprogramar cita en iPhone: el campo Nueva hora se salía de la ventana por la derecha. Ahora tiene el mismo ancho que el campo de fecha.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Wie je boekingspagina opende via de Vellu-homepage (Vind een salon) kwam op de iPhone halverwege de pagina uit, bij de behandelingen. De pagina opent nu altijd bovenaan, bij je omslagfoto en naam.",
          en: "Anyone opening your booking page through the Vellu homepage (Find a salon) landed halfway down the page on iPhone, at the treatments. The page now always opens at the top, at your cover photo and name.",
          es: "Quien abría tu página de reservas desde la página de inicio de Vellu (Buscar un salón) aparecía en el iPhone a mitad de página, en los tratamientos. Ahora la página se abre siempre arriba, en tu foto de portada y tu nombre.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Android-telefoons met de donkere modus aan (Samsung Internet, Chrome) maakten een lichte boekingspagina zelf donker en verkleurden je salonkleur, bijvoorbeeld lichtroze naar donkerpaars. Je pagina blijft nu precies zoals jij hem instelde: licht blijft licht, met je eigen kleur.",
          en: "Android phones with dark mode on (Samsung Internet, Chrome) darkened a light booking page by themselves and changed your salon colour, for example light pink into dark purple. Your page now stays exactly as you set it: light stays light, with your own colour.",
          es: "Los móviles Android con el modo oscuro activado (Samsung Internet, Chrome) oscurecían por su cuenta una página de reservas clara y cambiaban el color de tu salón, por ejemplo de rosa claro a morado oscuro. Ahora tu página se queda exactamente como la configuraste: clara, con tu propio color.",
        },
      },
    ],
  },
  {
    // Vijfde blok op 16-09 (notities per bezoek), zelfde achtervoegsel-truc.
    id: "2026-09-16e",
    date: "2026-09-16",
    title: { nl: "Notities per bezoek", en: "Notes per visit", es: "Notas por visita" },
    items: [
      {
        kind: "new", audience: ["owner", "staff"],
        text: {
          nl: "Op elke afspraakkaart staat nu een notitieblok tussen de allergie-regel en de knoppen. Tab Notitie: schrijf op wat je de klant hebt meegegeven, bijvoorbeeld elke dag nagelriemolie of over drie weken terugkomen.",
          en: "Every appointment card now has a notes block between the allergy line and the buttons. Tab Note: write down what you advised the client, for example cuticle oil every day or come back in three weeks.",
          es: "Cada tarjeta de cita tiene ahora un bloque de notas entre la línea de alergias y los botones. Pestaña Nota: apunta lo que le aconsejaste al cliente, por ejemplo aceite de cutículas a diario o volver en tres semanas.",
        },
      },
      {
        kind: "new", audience: ["owner", "staff"],
        text: {
          nl: "Komt de klant terug, dan opent het blok op de tab Vorige keer met wat je toen schreef en de vraag Gedaan? met Ja of Nee. Zo weet je bij binnenkomst wat je hebt geadviseerd en of ze het heeft opgevolgd. Medewerkers zien de notities van hun eigen afspraken.",
          en: "When the client returns, the block opens on the Last time tab with what you wrote then and the question Done? with Yes or No. So when she walks in you know what you advised and whether she followed it. Team members see the notes of their own appointments.",
          es: "Cuando el cliente vuelve, el bloque se abre en la pestaña La última vez con lo que escribiste entonces y la pregunta ¿Lo hizo? con Sí o No. Así sabes al entrar qué le aconsejaste y si lo siguió. El equipo ve las notas de sus propias citas.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Wachtlijst: aanmeldingen voor een dag die al voorbij is verdwijnen nu vanzelf. Je hoeft ze niet meer zelf weg te halen.",
          en: "Waitlist: sign-ups for a day that has already passed now disappear by themselves. You no longer have to remove them yourself.",
          es: "Lista de espera: las inscripciones para un día que ya pasó desaparecen solas. Ya no tienes que quitarlas tú.",
        },
      },
    ],
  },
  {
    // Vierde blok op 16-09 (dagweergave), zelfde achtervoegsel-truc.
    id: "2026-09-16d",
    date: "2026-09-16",
    title: { nl: "Dagweergave vernieuwd", en: "Day view redesigned", es: "Vista de día renovada" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Agenda, dagweergave: één datumregel met het aantal afspraken en de verwachte omzet, daaronder een weekstrook om snel een dag te kiezen (stipje = afspraken) en drie knoppen: Afspraak, Blokkeer tijd, Blokkeer behandeling. Op de telefoon én op de computer.",
          en: "Calendar, day view: one date line with the number of appointments and the expected revenue, below it a week strip to pick a day quickly (dot = appointments) and three buttons: Appointment, Block time, Block treatment. On the phone and on the computer.",
          es: "Agenda, vista de día: una línea de fecha con el número de citas y los ingresos previstos, debajo una tira semanal para elegir un día rápidamente (punto = citas) y tres botones: Cita, Bloquear hora, Bloquear tratamiento. En el móvil y en el ordenador.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Tijdlijn: elke afspraak toont de prijs, vrije gaten van minstens een half uur staan gestippeld met de tijd erin en openen met één tik een nieuwe afspraak op dat tijdstip, pauzes en blokkades zijn grijs gearceerd, en de nu-lijn staat in je eigen kleur met de tijd erbij.",
          en: "Timeline: every appointment shows the price, free gaps of at least half an hour appear dotted with the time in them and open a new appointment at that time with one tap, breaks and blocks are hatched grey, and the now line is in your own colour with the time next to it.",
          es: "Línea de tiempo: cada cita muestra el precio, los huecos libres de al menos media hora aparecen punteados con la hora y abren una nueva cita a esa hora con un toque, las pausas y bloqueos van rayados en gris, y la línea de ahora está en tu color con la hora al lado.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Tik op een afspraak in de tijdlijn en er opent een paneel met de volledige afspraakkaart en al haar knoppen (Markeer voltooid, Verplaats, Bewerk, No-show, Annuleer, agenda, WhatsApp). De lange lijst met kaarten onder de tijdlijn staat ingeklapt achter Lijst met alle knoppen.",
          en: "Tap an appointment in the timeline and a panel opens with the full appointment card and all its buttons (Mark complete, Reschedule, Edit, No-show, Cancel, calendar, WhatsApp). The long list of cards under the timeline is collapsed behind List with all buttons.",
          es: "Toca una cita en la línea de tiempo y se abre un panel con la tarjeta completa y todos sus botones (Completar, Reprogramar, Editar, No-show, Cancelar, calendario, WhatsApp). La larga lista de tarjetas bajo la línea de tiempo queda plegada tras Lista con todos los botones.",
        },
      },
    ],
  },
  {
    // Derde blok op 16-09 (medewerkersapp), zelfde achtervoegsel-truc.
    id: "2026-09-16c",
    date: "2026-09-16",
    title: { nl: "Nieuwe look medewerkersapp", en: "New look for the team app", es: "Nuevo aspecto de la app del equipo" },
    items: [
      {
        kind: "new", audience: ["staff"],
        text: {
          nl: "Je app heeft dezelfde stijl gekregen als de website en de boekingspagina: zwevende kaarten met zachte vierkante hoeken. Bovenaan tegels voor deze week, deze maand en je totaal, daaronder Vandaag met je afspraken naast Snelle acties (afspraak toevoegen, boekingspagina bekijken of de link kopiëren, agenda exporteren, telefoon-agenda koppelen) en je populairste behandelingen, met de omzetgrafiek eronder.",
          en: "Your app now has the same style as the website and the booking page: floating cards with soft square corners. At the top tiles for this week, this month and your total, below that Today with your appointments next to Quick actions (add appointment, view or copy the booking link, export calendar, link phone calendar) and your most popular services, with the revenue chart below.",
          es: "Tu app tiene ahora el mismo estilo que la web y la página de reservas: tarjetas flotantes con esquinas cuadradas suaves. Arriba mosaicos de esta semana, este mes y tu total, debajo Hoy con tus citas junto a Acciones rápidas (añadir cita, ver o copiar el enlace de reservas, exportar calendario, vincular calendario del móvil) y tus tratamientos más populares, con el gráfico de ingresos debajo.",
        },
      },
      {
        kind: "improved", audience: ["staff"],
        text: {
          nl: "Zijbalk: bovenaan een kaart met je naam, salon en rol en de boekingslink met een oog (bekijken) en een schakel (kopiëren). Bovenaan de pagina staat op Dashboard en Agenda één knop + Afspraak toevoegen.",
          en: "Sidebar: a card at the top with your name, salon and role, and the booking link with an eye (view) and a link icon (copy). The top of the page has one + Add appointment button on Dashboard and Calendar.",
          es: "Barra lateral: arriba una tarjeta con tu nombre, salón y rol, y el enlace de reservas con un ojo (ver) y un icono de enlace (copiar). Arriba de la página hay un botón + Agregar cita en Panel y Agenda.",
        },
      },
      {
        kind: "improved", audience: ["staff"],
        text: {
          nl: "Afspraakkaart: één rij knoppen (Voltooid in de salonkleur, Prijs, No-show, Annuleer) met rechts eronder kleine icoontjes voor Google Agenda en WhatsApp. Op de telefoon staat Voltooid op volle breedte met de andere drie in één rij eronder.",
          en: "Appointment card: one row of buttons (Complete in the salon colour, Price, No-show, Cancel) with small icons below right for Google Calendar and WhatsApp. On phones Complete spans the full width with the other three in one row below.",
          es: "Tarjeta de cita: una fila de botones (Completar en el color del salón, Precio, No-show, Cancelar) con pequeños iconos abajo a la derecha para Google Calendar y WhatsApp. En el móvil Completar ocupa todo el ancho con los otros tres en una fila debajo.",
        },
      },
      {
        kind: "improved", audience: ["staff"],
        text: {
          nl: "Agenda, Klanten, Facturen en Instellingen in dezelfde stijl: rustige grijze knoppen voor Blokkeer tijd, Blokkeer behandeling en Extra werkdag (op de telefoon drie gelijke knoppen met de weeknavigatie eronder), weekrooster en periodestrook als kaart, klanten en facturen als zwevende rijen met een vierkante initiaal, tegels met een icoon.",
          en: "Calendar, Clients, Invoices and Settings in the same style: calm grey buttons for Block time, Block treatment and Extra workday (on phones three equal buttons with the week navigation below), week grid and period strip as cards, clients and invoices as floating rows with a square initial, tiles with an icon.",
          es: "Agenda, Clientes, Facturas y Ajustes en el mismo estilo: botones grises tranquilos para Bloquear tiempo, Bloquear tratamiento y Día extra (en el móvil tres botones iguales con la navegación semanal debajo), cuadrícula semanal y franja de periodo como tarjetas, clientes y facturas como filas flotantes con una inicial cuadrada, mosaicos con icono.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "De app van je medewerkers heeft nu dezelfde nieuwe look als jouw dashboard: tegels, Vandaag naast snelle acties, dezelfde afspraakkaart en agenda.",
          en: "Your team members' app now has the same new look as your dashboard: tiles, Today next to quick actions, the same appointment card and calendar.",
          es: "La app de tu equipo tiene ahora el mismo aspecto nuevo que tu panel: mosaicos, Hoy junto a acciones rápidas, la misma tarjeta de cita y agenda.",
        },
      },
    ],
  },
  {
    // Tweede release op dezelfde dag: id met achtervoegsel zodat wie
    // "2026-09-16" al zag dit blok nog wél krijgt (string-vergelijking).
    id: "2026-09-16b",
    date: "2026-09-16",
    title: { nl: "Nieuwe look dashboard", en: "New dashboard look", es: "Nuevo aspecto del panel" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Je dashboard heeft dezelfde stijl gekregen als de website en je boekingspagina: zwevende kaarten met zachte vierkante hoeken. Bovenaan vier tegels (deze week, deze maand, dit jaar en je beoordeling), daaronder Vandaag met je afspraken naast Snelle acties als tegels en je populairste behandelingen, en de omzetgrafiek over de volle breedte.",
          en: "Your dashboard now has the same style as the website and your booking page: floating cards with soft square corners. At the top four tiles (this week, this month, this year and your rating), below that Today with your appointments next to Quick actions as tiles and your most popular services, and the revenue chart across the full width.",
          es: "Tu panel tiene ahora el mismo estilo que la web y tu página de reservas: tarjetas flotantes con esquinas cuadradas suaves. Arriba cuatro mosaicos (esta semana, este mes, este año y tu valoración), debajo Hoy con tus citas junto a Acciones rápidas como mosaicos y tus tratamientos más populares, y el gráfico de ingresos a todo el ancho.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Zijbalk: je salon staat bovenaan als kaart met logo, plaats en plan, met je boekingslink eronder. Het oog opent je pagina, de schakel kopieert de link. De knoppen Preview en Kopieer bovenaan de pagina zijn daarheen verhuisd; bovenaan staat nu alleen nog + Afspraak toevoegen.",
          en: "Sidebar: your salon sits at the top as a card with logo, city and plan, with your booking link below it. The eye opens your page, the link icon copies the link. The Preview and Copy buttons at the top of the page moved there; the top now only has + Add appointment.",
          es: "Barra lateral: tu salón aparece arriba como tarjeta con logo, ciudad y plan, con tu enlace de reservas debajo. El ojo abre tu página, el icono de enlace copia el enlace. Los botones Vista previa y Copiar de la parte superior se han movido allí; arriba solo queda + Agregar cita.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Afspraakkaart: op de computer één rij knoppen (Markeer voltooid in je kleur, Verplaats, Bewerk, No-show, Annuleer) met rechts eronder kleine vierkante icoontjes voor Google Agenda, WhatsApp, product verkopen en verwijderen. Op de telefoon staat Markeer voltooid op volle breedte met de vier knoppen in twee rijen eronder.",
          en: "Appointment card: on desktop one row of buttons (Mark complete in your colour, Reschedule, Edit, No-show, Cancel) with small square icons below right for Google Calendar, WhatsApp, selling a product and delete. On phones Mark complete spans the full width with the four buttons in two rows below.",
          es: "Tarjeta de cita: en el ordenador una fila de botones (Completar en tu color, Reprogramar, Editar, No-show, Cancelar) con pequeños iconos cuadrados abajo a la derecha para Google Calendar, WhatsApp, vender un producto y eliminar. En el móvil Completar ocupa todo el ancho con los cuatro botones en dos filas debajo.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Telefoon: de balk onderaan heeft hoogstens vijf knoppen: Dashboard, Agenda, Kassa (Professional), Klanten en Meer. Analytics, Facturen en Instellingen vind je onder Meer.",
          en: "Phone: the bottom bar has at most five buttons: Dashboard, Calendar, Sales (Professional), Clients and More. Analytics, Invoices and Settings are under More.",
          es: "Móvil: la barra inferior tiene como máximo cinco botones: Panel, Agenda, Caja (Professional), Clientes y Más. Analítica, Facturas y Ajustes están bajo Más.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Agenda, Verkoop, Klanten, Analytics en Facturen in dezelfde stijl: Blokkeer tijd en Blokkeer behandeling zijn rustige grijze knoppen in plaats van rood, het weekrooster en de periodestrook zijn kaarten, klanten en facturen staan als zwevende rijen met een vierkante initiaal, en Facturen en Analytics openen met tegels met een icoon.",
          en: "Calendar, Sales, Clients, Analytics and Invoices in the same style: Block time and Block treatment are calm grey buttons instead of red, the week grid and period strip are cards, clients and invoices are floating rows with a square initial, and Invoices and Analytics open with icon tiles.",
          es: "Agenda, Ventas, Clientes, Analítica y Facturas en el mismo estilo: Bloquear tiempo y Bloquear tratamiento son botones grises tranquilos en lugar de rojos, la cuadrícula semanal y la franja de periodo son tarjetas, clientes y facturas son filas flotantes con una inicial cuadrada, y Facturas y Analítica abren con mosaicos con icono.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Kassa: de vier rapportknoppen staan onder één kopje Verkooprapport (PDF) als Dag, Maand, Kwartaal en Jaar, even breed op één rij.",
          en: "Sales: the four report buttons now sit under one heading Sales report (PDF) as Day, Month, Quarter and Year, equal width on one row.",
          es: "Caja: los cuatro botones de informe están bajo un solo título Informe de ventas (PDF) como Día, Mes, Trimestre y Año, del mismo ancho en una fila.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Stempelkaart per teamlid: op de klantkaart staat nu bij elk teamlid een eigen schakelaar. Zet je die uit, dan tellen bezoeken bij dat teamlid niet mee en krijgt de klant daar geen code voor; bij de anderen spaart ze gewoon door.",
          en: "Loyalty card per team member: the client card now has a switch next to each team member. Turn it off and visits with that team member no longer count and no code is issued for them; with the others the client keeps collecting.",
          es: "Tarjeta de fidelidad por miembro del equipo: la ficha del cliente tiene ahora un interruptor junto a cada miembro. Si lo desactivas, las visitas con esa persona no cuentan y no se emite código; con los demás sigue acumulando.",
        },
      },
      {
        kind: "improved", audience: ["staff"],
        text: {
          nl: "Ook in jouw app hebben kaarten en afspraken nu dezelfde zachte vierkante hoeken en zwevende schaduw als de website en de boekingspagina.",
          en: "In your app too, cards and appointments now have the same soft square corners and floating shadow as the website and the booking page.",
          es: "También en tu app, las tarjetas y las citas tienen ahora las mismas esquinas cuadradas suaves y sombra flotante que la web y la página de reservas.",
        },
      },
    ],
  },
  {
    id: "2026-09-16",
    date: "2026-09-16",
    title: { nl: "No-show-vergoeding", en: "No-show fee", es: "Tarifa por ausencia" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Instellingen, naast de no-show-blokkade: zet een no-show-vergoeding aan van 10, 20, 25, 50 of 100% van het afspraakbedrag. Bij het aanzetten vragen we of we de zin in je boekingsbeleid mogen zetten, want zonder die zin kun je niets rekenen. Klanten zien het percentage bij het boeken, vlak voor ze akkoord gaan met je beleid.",
          en: "Settings, next to the no-show block: turn on a no-show fee of 10, 20, 25, 50 or 100% of the appointment price. When you turn it on we ask whether we may add the sentence to your booking policy, because without it you cannot charge anything. Clients see the percentage when booking, right before they accept your policy.",
          es: "Ajustes, junto al bloqueo por ausencia: activa una tarifa por ausencia del 10, 20, 25, 50 o 100% del importe de la cita. Al activarla te preguntamos si podemos añadir la frase a tu política de reservas, porque sin ella no puedes cobrar nada. Los clientes ven el porcentaje al reservar, justo antes de aceptar tu política.",
        },
      },
      {
        kind: "new", audience: ["owner", "staff"],
        text: {
          nl: "Markeer je een afspraak als no-show, dan staat het vergoedingsbedrag op de afspraakkaart, in de app van de eigenaar met een WhatsApp-betaalverzoek. Vellu int niets zelf.",
          en: "When you mark an appointment as a no-show, the fee amount appears on the appointment card, in the owner app with a WhatsApp payment request. Vellu does not collect anything itself.",
          es: "Si marcas una cita como ausencia, el importe de la tarifa aparece en la tarjeta de la cita, en la app del propietario con una solicitud de pago por WhatsApp. Vellu no cobra nada por sí mismo.",
        },
      },
    ],
  },
  {
    id: "2026-09-15",
    date: "2026-09-15",
    title: { nl: "Vierkante knoppen", en: "Square buttons", es: "Botones cuadrados" },
    items: [
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Knoppen, filters en labels hebben nu zachte vierkante hoeken in plaats van pilvormen, in de app én op je boekingspagina, in dezelfde stijl als de Vellu-website. Schakelaars en ronde iconen blijven rond.",
          en: "Buttons, filters and labels now have soft square corners instead of pill shapes, in the app and on your booking page, in the same style as the Vellu website. Switches and round icons stay round.",
          es: "Los botones, filtros y etiquetas tienen ahora esquinas cuadradas suaves en lugar de forma de píldora, en la app y en tu página de reservas, en el mismo estilo que la web de Vellu. Los interruptores y los iconos redondos siguen redondos.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Afspraakkaart: de knoppen staan in vaste rijen — Afronden op volle breedte, daaronder Verplaats, Bewerk, No-show en Annuleer even groot, en onderaan Google Agenda, WhatsApp en de kleine icoontjes op één rij.",
          en: "Appointment card: the buttons now sit in fixed rows — Mark complete full width, then Reschedule, Edit, No-show and Cancel at equal size, and Google Calendar, WhatsApp and the small icons on one row at the bottom.",
          es: "Tarjeta de cita: los botones están ahora en filas fijas — Completar a todo el ancho, debajo Reprogramar, Editar, No-show y Cancelar del mismo tamaño, y abajo Google Calendar, WhatsApp y los iconos pequeños en una sola fila.",
        },
      },
      {
        kind: "new", audience: ["owner", "staff"],
        text: {
          nl: "Je boekingspagina heeft een nieuwe look: een Boek-knop bovenin naast Delen met de eerstvolgende beschikbare dag, je logo over de rand van je foto, diensten als kaarten met foto of icoon, teamkaarten met een Boek-knop per medewerker, een fotoraster, reviewkaarten, en openingstijden van de hele week naast je contactgegevens. Op de telefoon staat onderaan een vaste balk met het eerstvolgende slot en Boek. Alles in je eigen kleur en licht/donker-keuze.",
          en: "Your booking page has a new look: a Book button at the top next to Share with the next available day, your logo over the edge of your photo, services as cards with a photo or icon, team cards with a Book button per team member, a photo grid, review cards, and the full week of opening hours next to your contact details. On phones a fixed bar at the bottom shows the next slot and Book. All in your own colour and light/dark choice.",
          es: "Tu página de reservas tiene un nuevo aspecto: un botón Reservar arriba junto a Compartir con el próximo día disponible, tu logo sobre el borde de tu foto, servicios como tarjetas con foto o icono, tarjetas de equipo con un botón Reservar por persona, una cuadrícula de fotos, tarjetas de reseñas y el horario de toda la semana junto a tus datos de contacto. En el móvil, una barra fija abajo muestra el próximo hueco y Reservar. Todo en tu propio color y modo claro/oscuro.",
        },
      },
      {
        kind: "new", audience: ["owner", "staff"],
        text: {
          nl: "Boeken zelf is ook vernieuwd: bovenaan de datumkeuze staat een kaart met de eerstvolgende vrije tijd (één tik kiest dag én tijd), diensten, tijden en het overzicht zijn kaarten in dezelfde stijl, en het bevestigingsscherm toont wanneer, wat, waar en het bedrag, met knoppen voor je agenda, WhatsApp en de route.",
          en: "Booking itself is refreshed too: the date step opens with a card showing the next free time (one tap picks day and time), services, times and the overview are cards in the same style, and the confirmation screen shows when, what, where and the amount, with buttons for your calendar, WhatsApp and directions.",
          es: "Reservar también se ha renovado: el paso de fecha empieza con una tarjeta con la próxima hora libre (un toque elige día y hora), los servicios, horas y el resumen son tarjetas del mismo estilo, y la pantalla de confirmación muestra cuándo, qué, dónde y el importe, con botones para tu calendario, WhatsApp y cómo llegar.",
        },
      },
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Categorieknoppen boven je diensten: de pijlen links en rechts staan er alleen nog als niet alle categorieën op één rij passen. Op de boekingspagina én in de boekflow.",
          en: "Category buttons above your services: the left and right arrows only appear when not all categories fit on one row. On the booking page and in the booking flow.",
          es: "Botones de categoría sobre tus servicios: las flechas izquierda y derecha solo aparecen cuando no caben todas las categorías en una fila. En la página de reservas y en el flujo de reserva.",
        },
      },
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Teamkaart: past de bio niet in drie regels, dan staat er Lees meer. Dat opent een venster met de hele tekst, alle diensten van die medewerker en een Boek-knop. De kaarten blijven even hoog.",
          en: "Team card: if the bio does not fit in three lines, a Read more link appears. It opens a window with the full text, all of that team member's services and a Book button. The cards stay the same height.",
          es: "Tarjeta de equipo: si la bio no cabe en tres líneas, aparece Leer más. Abre una ventana con el texto completo, todos los servicios de esa persona y un botón Reservar. Las tarjetas mantienen la misma altura.",
        },
      },
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "De pagina's Privacy, Voorwaarden, Contact, Verwerkersovereenkomst en Google Agenda-integratie staan nu in dezelfde stijl als de website. Onderaan de homepage verdwijnt de zwevende proefknop zodra de grote knop in beeld is, en de voetregels staan vrij van de chat-knop.",
          en: "The Privacy, Terms, Contact, Data Processing Agreement and Google Calendar integration pages now share the website's style. At the bottom of the homepage the floating trial button disappears once the big button is in view, and the footer lines stay clear of the chat button.",
          es: "Las páginas de Privacidad, Términos, Contacto, Acuerdo de tratamiento e integración con Google Calendar tienen ahora el mismo estilo que la web. Al final de la página de inicio, el botón flotante de prueba desaparece cuando el botón grande está a la vista, y las líneas del pie quedan libres del botón de chat.",
        },
      },
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "De cookiemelding volgt nu de nieuwe stijl: op je boekingspagina neutraal in jouw licht- of donkerthema (geen Vellu-goud meer) en op de telefoon boven de Boek-balk.",
          en: "The cookie notice now follows the new style: on your booking page it is neutral in your light or dark theme (no more Vellu gold) and on phones it sits above the Book bar.",
          es: "El aviso de cookies sigue ahora el nuevo estilo: en tu página de reservas es neutro en tu tema claro u oscuro (sin el dorado de Vellu) y en el móvil queda encima de la barra Reservar.",
        },
      },
      {
        kind: "fix", audience: ["owner", "staff"],
        text: {
          nl: "Deel-knop op je boekingspagina: het deel-icoon is nu ook zichtbaar als je huisstijlkleur wit of heel licht is.",
          en: "Share button on your booking page: the share icon is now visible even when your brand colour is white or very light.",
          es: "Botón Compartir en tu página de reservas: el icono ahora también se ve cuando tu color de marca es blanco o muy claro.",
        },
      },
      {
        kind: "fix", audience: ["owner", "staff"],
        text: {
          nl: "Teamkaart: laadt een teamfoto niet, dan staat er een persoon-icoon in je kleur in plaats van het kapotte plaatje van de browser.",
          en: "Team card: if a team photo fails to load, a person icon in your colour is shown instead of the browser's broken-image glyph.",
          es: "Tarjeta de equipo: si una foto del equipo no carga, se muestra un icono de persona en tu color en lugar del símbolo de imagen rota del navegador.",
        },
      },
      {
        kind: "improved", audience: ["owner"],
        text: {
          nl: "Snelle acties op het dashboard: alle knoppen even groot met het label op één regel; op een smaller scherm netjes verdeeld over twee of drie rijen.",
          en: "Quick actions on the dashboard: all buttons the same size with the label on one line; on a narrower screen neatly split over two or three rows.",
          es: "Acciones rápidas en el panel: todos los botones del mismo tamaño con la etiqueta en una sola línea; en una pantalla más estrecha, repartidos en dos o tres filas.",
        },
      },
    ],
  },
  {
    id: "2026-09-09",
    date: "2026-09-09",
    title: { nl: "Prijs per behandeling bij een gedeelde boeking", en: "Price per treatment in a shared booking", es: "Precio por tratamiento en una reserva compartida" },
    items: [
      {
        kind: "new", audience: ["owner", "staff"],
        text: {
          nl: "Boekt een klant twee behandelingen bij twee stylistes, dan staat op de kaart nu per behandeling de tijd, de stylist én de eigen prijs. Met het medewerkerfilter zie je haar bedrag groot en het totaal klein. De factuur blijft één factuur, maar toont elke behandeling met stylist en prijs en dan het totaal; medewerkers factureren vanuit hun eigen app alleen hun deel.",
          en: "When a client books two treatments with two stylists, the card now shows each treatment's time, stylist and own price. With the team-member filter you see her amount large and the total small. The invoice stays one invoice but lists each treatment with stylist and price, then the total; team members invoice only their part from their own app.",
          es: "Si un cliente reserva dos tratamientos con dos estilistas, la tarjeta muestra ahora por tratamiento la hora, la estilista y su propio precio. Con el filtro de equipo ves su importe en grande y el total en pequeño. La factura sigue siendo una, pero muestra cada tratamiento con estilista y precio y luego el total; las trabajadoras facturan solo su parte desde su propia app.",
        },
      },
    ],
  },
  {
    id: "2026-09-08",
    date: "2026-09-08",
    title: { nl: "Stempelkaart voor gekozen klanten", en: "Loyalty card for chosen clients", es: "Tarjeta de fidelidad para clientes elegidos" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Licht of donker: kies bij Instellingen → Salon → Stijl waarin je boekingspagina opent (Licht, Donker of Apparaat volgen). Tot nu toe opende de pagina altijd donker.",
          en: "Light or dark: under Settings → Salon → Style choose how your booking page opens (Light, Dark or Follow device). Until now it always opened dark.",
          es: "Claro u oscuro: en Ajustes → Salón → Estilo elige cómo se abre tu página de reservas (Claro, Oscuro o Según el dispositivo). Hasta ahora siempre se abría en oscuro.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Stempelkaart: kies bij Instellingen → Klanten & marketing 'Alle klanten' of 'Alleen gekozen klanten'. Bij gekozen klanten zet je per klant de schakelaar 'Stempelkaart' aan op haar klantkaart; alleen zij sparen en krijgen een code.",
          en: "Loyalty card: under Settings → Clients & marketing choose 'All clients' or 'Only chosen clients'. With chosen clients you turn on the 'Loyalty card' switch on a client's card; only they collect stamps and get a code.",
          es: "Tarjeta de fidelidad: en Ajustes → Clientes y marketing elige «Todos los clientes» o «Solo clientes elegidos». Con clientes elegidos activas el interruptor «Tarjeta de fidelidad» en la ficha del cliente; solo ellos acumulan sellos y reciben un código.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Klanten: dubbele klanten worden weer herkend (ook als het nummer eens als 06 en eens als +316 is ingevuld, of bij dezelfde naam) en samenvoegen werkt weer, ook na een eerdere samenvoeging.",
          en: "Clients: duplicate clients are recognised again (also when the number was entered once as 06 and once as +316, or with the same name) and merging works again, also after an earlier merge.",
          es: "Clientes: los clientes duplicados se vuelven a reconocer (también si el número se escribió una vez como 06 y otra como +316, o con el mismo nombre) y combinar vuelve a funcionar, también tras una combinación anterior.",
        },
      },
    ],
  },
  {
    id: "2026-09-07b",
    date: "2026-09-07",
    title: { nl: "Vooruitbetalen", en: "Paying in advance", es: "Pago por adelantado" },
    items: [
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Vooruitbetalen: klanten kunnen bij het boeken vooraf betalen (aanzetten bij Instellingen → Betaalverzoeken; werkt met je betaallink en/of IBAN). De afspraak staat als reservering in je agenda tot jij op 'Betaling ontvangen' tikt; niet betaald binnen de termijn, dan vervalt hij vanzelf en komt de tijd weer vrij.",
          en: "Paying in advance: clients can pay upfront when booking (enable it under Settings → Payment requests; works with your payment link and/or IBAN). The appointment sits in your agenda as a reservation until you tap 'Payment received'; not paid within the deadline, and it expires by itself, freeing the slot.",
          es: "Pago por adelantado: los clientes pueden pagar al reservar (actívalo en Ajustes → Solicitudes de pago; funciona con tu enlace de pago y/o IBAN). La cita queda como reserva en tu agenda hasta que pulses «Pago recibido»; si no paga dentro del plazo, caduca sola y la hora vuelve a quedar libre.",
        },
      },
      {
        kind: "new", audience: ["owner", "staff"],
        text: {
          nl: "Vooruitbetaald en toch een duurdere behandeling gekozen? Pas de afspraak aan via 'Bewerk': de klant krijgt dan alleen het verschil als betaalverzoek, de kaart toont wat er nog openstaat, en de factuur trekt de vooruitbetaling af. Eén factuur, geen twee.",
          en: "Paid in advance but chose a more expensive treatment? Adjust the appointment via 'Edit': the client then only gets the difference as a payment request, the card shows what is still open, and the invoice deducts the prepayment. One invoice, not two.",
          es: "¿Pagó por adelantado pero eligió un tratamiento más caro? Ajusta la cita con «Editar»: el cliente solo recibe la diferencia como solicitud de pago, la tarjeta muestra lo que queda pendiente y la factura descuenta el pago por adelantado. Una factura, no dos.",
        },
      },
      {
        kind: "new", audience: ["owner", "staff"],
        text: {
          nl: "Te veel vooruitbetaald (goedkopere behandeling gekozen)? De kaart toont het bedrag; vraag via WhatsApp het rekeningnummer, maak het over en tik op 'Terugbetaald': de klant krijgt een bevestiging.",
          en: "Paid too much in advance (cheaper treatment chosen)? The card shows the amount; ask for the account number via WhatsApp, transfer it and tap 'Refunded': the client gets a confirmation.",
          es: "¿Pagó de más por adelantado (eligió un tratamiento más barato)? La tarjeta muestra el importe; pide el número de cuenta por WhatsApp, transfiérelo y pulsa «Devuelto»: el cliente recibe una confirmación.",
        },
      },
      {
        kind: "new", audience: ["staff"],
        text: {
          nl: "Prijs aanpassen op je eigen afspraak (bijvoorbeeld een andere behandeling in de salon): tik op 'Prijs' op de kaart. Had de klant vooruitbetaald, dan krijgt ze automatisch alleen het verschil als betaalverzoek.",
          en: "Adjust the price on your own appointment (for example a different treatment in the salon): tap 'Price' on the card. If the client paid in advance, she automatically gets only the difference as a payment request.",
          es: "Ajusta el precio de tu propia cita (por ejemplo, otro tratamiento en el salón): pulsa «Precio» en la tarjeta. Si el cliente pagó por adelantado, recibe automáticamente solo la diferencia como solicitud de pago.",
        },
      },
      {
        kind: "new", audience: ["staff"],
        text: {
          nl: "Vooruitbetalen: een afspraak met 'Wacht op betaling' is een reservering. Zie je het geld binnenkomen, tik dan op 'Betaling ontvangen'; de klant krijgt dan haar bevestiging.",
          en: "Paying in advance: an appointment marked 'Awaiting payment' is a reservation. Once the money is in, tap 'Payment received' and the client gets her confirmation.",
          es: "Pago por adelantado: una cita con «Pendiente de pago» es una reserva. Cuando llegue el dinero, pulsa «Pago recibido» y el cliente recibirá su confirmación.",
        },
      },
    ],
  },
  {
    id: "2026-09-07",
    date: "2026-09-07",
    title: { nl: "Stempelkaart, reviews en meer", en: "Loyalty card, reviews and more", es: "Tarjeta de fidelidad, reseñas y más" },
    items: [
      {
        kind: "new", audience: ["owner", "staff"],
        text: {
          nl: "Stempelkaart: na elke X bezoeken krijgt de klant automatisch een persoonlijke kortingscode. Instellen bij Instellingen → Klanten & marketing; de stand zie je op elke klantkaart. Teamsalon? Kies 'per teamlid': dan geldt een code alleen bij de medewerker bij wie hij is gespaard.",
          en: "Loyalty card: after every X visits the client automatically gets a personal discount code. Set it up under Settings → Clients & marketing; progress shows on every client card. Team salon? Choose 'per team member': a code is then only valid with the person it was earned with.",
          es: "Tarjeta de fidelidad: tras cada X visitas el cliente recibe automáticamente un código de descuento personal. Actívala en Ajustes → Clientes y marketing; el progreso se ve en cada ficha de cliente. ¿Salón en equipo? Elige «por miembro del equipo»: el código solo vale con la persona con la que se consiguió.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Nodig een salon uit (Instellingen → Klanten & marketing): stuur je uitnodiging nu met één tik via WhatsApp, met je eigen boekingspagina erin — meldt zij zich aan, dan krijgen jullie allebei 2 weken gratis.",
          en: "Refer a salon (Settings → Clients & marketing): send your invitation with one tap via WhatsApp, with your own booking page in it — if she signs up, you both get 2 weeks free.",
          es: "Recomienda un salón (Ajustes → Clientes y marketing): envía tu invitación con un toque por WhatsApp, con tu página de reservas incluida; si se registra, ambas conseguís 2 semanas gratis.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Reviews: klanten kunnen anoniem plaatsen, en 'Schrijf een review' op je salonpagina stuurt de klant nu echt haar reviewlink.",
          en: "Reviews: clients can post anonymously, and 'Write a review' on your salon page now actually sends the client her review link.",
          es: "Reseñas: los clientes pueden publicar de forma anónima, y «Escribir una reseña» en tu página ahora envía de verdad el enlace al cliente.",
        },
      },
      {
        kind: "new", audience: ["owner"],
        text: {
          nl: "Telefoonnummer op je salonpagina: klanten kiezen nu tussen bellen en WhatsApp (vul je WhatsApp-nummer in bij Contactgegevens).",
          en: "Phone number on your salon page: clients now choose between calling and WhatsApp (fill in your WhatsApp number under Contact details).",
          es: "Teléfono en tu página: los clientes ahora eligen entre llamar y WhatsApp (rellena tu número de WhatsApp en Datos de contacto).",
        },
      },
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Verjaardag: ook in te vullen bij '+ Afspraak' en bij 'Klant bewerken' — inclusief de datum die de klant zelf bij het boeken invulde.",
          en: "Birthday: can now also be entered under '+ Appointment' and 'Edit client' — including the date the client entered herself when booking.",
          es: "Cumpleaños: ahora también en «+ Cita» y en «Editar cliente», incluida la fecha que el cliente puso al reservar.",
        },
      },
      {
        kind: "improved", audience: ["owner", "staff"],
        text: {
          nl: "Omzet per medewerker: bij een boeking met twee stylisten telt nu ieders eigen deel, niet de hele boeking bij allebei.",
          en: "Revenue per team member: for a booking with two stylists each now counts her own part, not the whole booking for both.",
          es: "Ingresos por miembro del equipo: en una reserva con dos estilistas cada una cuenta ahora su parte, no toda la reserva para ambas.",
        },
      },
      {
        kind: "fix", audience: ["owner"],
        text: {
          nl: "Agenda dagweergave: kaarten overlappen niet meer en gebruiken hun hele hoogte; met een medewerkerfilter telde een boeking met meerdere behandelingen dubbel — opgelost.",
          en: "Agenda day view: cards no longer overlap and use their full height; with a team-member filter a multi-treatment booking counted twice — fixed.",
          es: "Agenda, vista de día: las tarjetas ya no se superponen y usan toda su altura; con un filtro por miembro, una reserva con varios tratamientos contaba doble — corregido.",
        },
      },
      {
        kind: "fix", audience: ["owner", "staff"],
        text: {
          nl: "Boeken en verplaatsen in een team: een blokkade of werktijd van de ene stylist blokkeert niet meer onterecht het deel van de andere.",
          en: "Booking and rescheduling in a team: one stylist's block or working hours no longer wrongly block the other stylist's part.",
          es: "Reservar y reprogramar en equipo: un bloqueo u horario de una estilista ya no bloquea indebidamente la parte de la otra.",
        },
      },
    ],
  },
];

// Alles wat nieuwer is dan wat deze gebruiker al zag én dan haar account,
// gefilterd op doelgroep. Leeg = niets tonen.
export function unseenReleases({ lastSeenId, userCreatedAt, audience }) {
  const created = userCreatedAt ? String(userCreatedAt).slice(0, 10) : "";
  return RELEASES
    .filter((r) => (!lastSeenId || r.id > lastSeenId) && (!created || r.date > created))
    .map((r) => ({ ...r, items: r.items.filter((it) => !it.audience || it.audience.includes(audience)) }))
    .filter((r) => r.items.length > 0);
}

export const LATEST_RELEASE_ID = RELEASES[0]?.id || "";
export const seenKey = (userId) => `vellu_release_seen_${userId || "anon"}`;
