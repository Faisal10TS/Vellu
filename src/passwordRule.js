// Wat Supabase Auth van een wachtwoord eist: minstens 6 tekens, met een letter
// EN een cijfer (gezien in de auth-logs van 30-12-2026: zeven keer achter elkaar
// geweigerd, terwijl het scherm alleen "min. 6 tekens" zei). Een regel voor elke
// plek waar iemand een wachtwoord kiest; verandert de instelling in Supabase
// (Authentication, Policies), dan ook hier.
export const passwordOk = (p) => String(p || "").length >= 6 && /[a-z]/i.test(p) && /[0-9]/.test(p);

export const passwordRule = (lang) => (lang === "nl" ? "Minimaal 6 tekens, met een letter en een cijfer."
  : lang === "es" ? "Mínimo 6 caracteres, con una letra y un número."
  : "At least 6 characters, with a letter and a number.");

// Weigering van Auth zelf, in gewone taal. Die teksten zijn Engels en sommen het
// hele alfabet op, dus nooit zo tonen. null = een andere fout.
// "Zelfde als nu" lijkt op de zin over een zwak wachtwoord, dus eerst dat.
export const passwordRefused = (error, lang) => {
  const code = error?.code || "", msg = String(error?.message || error || "");
  if (code === "same_password" || /different from the old/i.test(msg)) {
    return lang === "nl" ? "Dit is al je wachtwoord. Je kunt er gewoon mee inloggen, of kies een ander."
      : lang === "es" ? "Esta ya es tu contraseña. Puedes iniciar sesión con ella o elegir otra."
      : "This is already your password. You can sign in with it, or choose another one.";
  }
  if (code === "weak_password" || /password should/i.test(msg)) {
    return lang === "nl" ? "Dit wachtwoord is te makkelijk te raden. Kies een ander, met minimaal 6 tekens, een letter en een cijfer."
      : lang === "es" ? "Esta contraseña es demasiado fácil de adivinar. Elige otra, con al menos 6 caracteres, una letra y un número."
      : "This password is too easy to guess. Choose another one, with at least 6 characters, a letter and a number.";
  }
  return null;
};
