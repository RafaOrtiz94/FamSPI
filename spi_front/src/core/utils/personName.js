const capitalize = (w) => (w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : "");
const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Nombre de pila para saludar. El registro guarda fullname como "APELLIDO APELLIDO NOMBRE NOMBRE",
// asi que la primera palabra suele ser el apellido. Orden: given_name de Google (first_name del token)
// > la palabra que coincide con el correo (rafael.ortiz@ / rortiz@) > tercera palabra si viene en mayusculas
// > primera palabra.
export const firstName = (user, fallback = "") => {
  const given = String(user?.first_name || "").trim().split(/\s+/)[0];
  if (given) return capitalize(given);

  const raw = String(user?.fullname || user?.name || "").trim();
  if (!raw) return fallback;
  const parts = raw.split(/\s+/);
  if (parts.length === 1) return capitalize(parts[0]);

  const upper = raw === raw.toUpperCase();
  const local = fold(String(user?.email || "").split("@")[0]);
  if (local) {
    const tokens = local.split(/[._\-\d]+/).filter(Boolean);
    const words = parts.map(fold);
    // rafael.ortiz -> el primer token del correo es una palabra del nombre
    const byToken = words.findIndex((w) => w.length > 1 && w === tokens[0]);
    if (byToken >= 0 && tokens.length > 1) return capitalize(parts[byToken]);
    // rortiz -> inicial del nombre + apellido: la palabra con esa inicial que no es el apellido
    const surnameIdx = words.findIndex((w) => w.length > 2 && local.endsWith(w) && local.length > w.length);
    if (surnameIdx >= 0) {
      const initial = local.charAt(0);
      const candidates = words.map((w, i) => i).filter((i) => i !== surnameIdx && words[i].startsWith(initial));
      // En "APELLIDO APELLIDO NOMBRE" el nombre va despues de los dos apellidos.
      const nameIdx = (upper ? candidates.find((i) => i >= 2) : undefined) ?? candidates[0];
      if (nameIdx !== undefined) return capitalize(parts[nameIdx]);
    }
    if (byToken >= 0) return capitalize(parts[byToken]);
  }

  return capitalize(upper && parts.length >= 3 ? parts[2] : parts[0]);
};

export default firstName;
