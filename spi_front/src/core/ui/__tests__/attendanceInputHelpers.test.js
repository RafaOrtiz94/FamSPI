import { buildCityOptions, readRecentEntries, rememberRecentEntry, recentEntryOptions } from "../attendanceFlowUtils";

describe("buildCityOptions", () => {
  it("prefiere la escritura del catalogo y quita duplicados sin importar tildes ni mayusculas", () => {
    const cities = buildCityOptions(["Ambato", "Quito"], ["AMBATO", "quito", "Sin ciudad", ""]);
    expect(cities).toEqual(["Ambato", "Quito"]);
  });

  it("muestra con mayuscula inicial las ciudades en mayusculas que solo vienen de clientes", () => {
    expect(buildCityOptions([], ["SANTO DOMINGO", "LA LIBERTAD-SALINAS"])).toEqual(["La Libertad-Salinas", "Santo Domingo"]);
  });
});

describe("sugerencias recientes", () => {
  beforeEach(() => window.localStorage.clear());

  it("guarda lo ultimo primero, sin repetir y con maximo 8", () => {
    for (let i = 1; i <= 10; i += 1) rememberRecentEntry("destination", `Banco ${i}`);
    rememberRecentEntry("destination", "banco 5");
    const items = readRecentEntries("destination");
    expect(items).toHaveLength(8);
    expect(items[0]).toBe("banco 5");
    expect(items.filter((item) => item.toLowerCase() === "banco 5")).toHaveLength(1);
  });

  it("ignora texto vacio y separa por tipo", () => {
    rememberRecentEntry("prospect", "   ");
    rememberRecentEntry("prospect", "Clinica Norte");
    expect(readRecentEntries("prospect")).toEqual(["Clinica Norte"]);
    expect(readRecentEntries("destination")).toEqual([]);
    expect(recentEntryOptions("prospect")[0]).toMatchObject({ value: "Clinica Norte", label: "Clinica Norte" });
  });
});
