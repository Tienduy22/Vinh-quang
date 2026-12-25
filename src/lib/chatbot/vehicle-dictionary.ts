import { normalize } from "./text";
export const vehicles: Record<string,string[]> = {
  "Toyota": [
    "Vios",
    "Camry",
    "Corolla Altis",
    "Innova",
    "Fortuner",
    "Hilux",
    "Yaris",
    "Land Cruiser",
    "Land Cruiser Prado",
    "Hiace",
    "Alphard",
    "Rush",
    "Avanza",
    "Wigo",
    "Corolla Cross",
    "Granvia"
  ],
  "Mitsubishi": [
    "Mirage",
    "Attrage",
    "Outlander",
    "Xpander",
    "Triton",
    "Pajero Sport",
    "Jolie",
    "Zinger",
    "Grandis",
    "Lancer",
    "Galant"
  ],
  "Ford": [
    "Ranger",
    "Everest",
    "EcoSport",
    "Transit",
    "Explorer",
    "Focus",
    "Mondeo",
    "Fiesta",
    "Escape"
  ],
  "Chevrolet": ["Lacetti", "Cruze", "Spark", "Captiva", "Aveo", "Colorado", "Trailblazer"],
  "Daewoo": ["Matiz", "Gentra", "Nubira", "Lanos", "Leganza"],
  "Honda": [
    "Brio",
    "Jazz",
    "City",
    "Civic",
    "HR-V",
    "CR-V",
    "Accord"
  ],
  "Hyundai": [
    "Grand i10",
    "Accent",
    "Elantra",
    "Kona",
    "Tucson",
    "Santa Fe",
    "Solati"
  ],
  "Kia": [
    "Morning",
    "Soluto",
    "Cerato",
    "Optima",
    "Quoris",
    "Rondo",
    "Sorento",
    "Sedona"
  ],
  "Mazda": [
    "Mazda 2",
    "Mazda 3",
    "Mazda 6",
    "CX-3",
    "CX-30",
    "CX-5",
    "CX-8",
    "BT-50"
  ],
  "Nissan": [
    "Sunny",
    "Navara",
    "X-Trail",
    "Terra"
  ],
  "Suzuki": [
    "Celerio",
    "Swift",
    "Ciaz",
    "Ertiga",
    "Super Carry Pro",
    "Super Carry Truck",
    "Super Carry Van"
  ],
  "Isuzu": [
    "D-Max",
    "MU-X"
  ],
  "Peugeot": [
    "3008",
    "5008",
    "Traveller"
  ],
  "Mercedes-Benz": [
    "C-Class",
    "E-Class",
    "S-Class",
    "GLA",
    "GLC",
    "GLE",
    "GLS",
    "V-Class"
  ],
  "BMW": [
    "Series 3",
    "Series 5",
    "Series 7",
    "X1",
    "X3",
    "X5",
    "X7"
  ],
  "Audi": [
    "A3",
    "A4",
    "A6",
    "Q3",
    "Q5",
    "Q7"
  ],
  "Lexus": [
    "ES 250",
    "ES 300h",
    "LS 500",
    "LS 500h",
    "NX 300",
    "RX 300",
    "RX 350",
    "RX 500h",
    "RX 450h+",
    "LX 570"
  ],
  "Volkswagen": [
    "Polo Sedan",
    "Polo Hatchback",
    "Passat",
    "Tiguan Allspace",
    "Touareg"
  ],
  "Subaru": [
    "Forester 2.0i-L",
    "Forester 2.0i-S",
    "Forester 2.0i-S EyeSight",
    "Outback 2.5i-S EyeSight",
    "XV 2.0i-S EyeSight"
  ],
  "Land Rover": [
    "Range Rover Evoque",
    "Range Rover Velar",
    "Range Rover Sport",
    "Range Rover",
    "Discovery Sport",
    "Discovery",
    "Defender"
  ],
  "Porsche": [
    "Macan",
    "Macan S",
    "Cayenne",
    "Cayenne S",
    "Panamera",
    "Panamera 4",
    "911 Carrera",
    "911 Carrera S"
  ],
  "VinFast": [
    "Fadil",
    "Lux A2.0",
    "Lux SA2.0",
    "VF e34",
    "VF 8",
    "VF 9"
  ]
};
const aliases: Record<string,string> = { mitsubisi:"mitsubishi", santafe:"santa fe", "cx5":"cx 5", "cx8":"cx 8", "cx3":"cx 3", "cx30":"cx 30", "grand i 10":"grand i10", "i10":"grand i10", "mercedes":"mercedes benz", "pajero":"pajero sport" };
export function vehicleEntities(text:string) {
  let n=normalize(text); for(const [alias,target] of Object.entries(aliases)) n=n.replace(new RegExp(`\\b${alias}\\b`,"g"),target);
  const has=(t:string)=>` ${n} `.includes(` ${normalize(t)} `);
  const brand=Object.keys(vehicles).find(has);
  const matches=Object.entries(vehicles).flatMap(([b,ms])=>ms.filter(has).map(m=>({brand:b,model:normalize(m)}))).filter(m=>!brand||m.brand===brand).sort((a,b)=>b.model.length-a.model.length);
  const best=matches[0];
  // Avoid ordinary English words and one-letter aliases without vehicle context.
  const ambiguous=best && /^(city|focus|rush|swift|terra|transit|hiace)$/.test(best.model) && !brand && !/\b(xe|oto|o to|20\d{2}|bao duong|phu tung)\b/.test(n);
  return {...(brand?{brand}:{}),...(best&&!ambiguous?best:{})};
}
