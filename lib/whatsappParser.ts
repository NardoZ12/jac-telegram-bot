import { GoogleGenAI, Type, Schema } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

export interface ParsedReservation {
  isReservation: boolean;
  fechaTour: string;
  horaPickUp: string;
  nombreCliente: string;
  telefonoCliente: string;
  hotelPuntoEncuentro: string;
  habitacion: string;
  excursion: string;
  adultos: number;
  ninos: number;
  infantes: number;
  vendedor: string;
  precioTotal: number;
  abonado: number;
  saldoPendiente: number;
  moneda: string;
  metodoPago: string;
  notas: string;
}

const singleReservationSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    isReservation: {
      type: Type.BOOLEAN,
      description: "True si el mensaje contiene datos de una reserva o traslado turístico; false si es saludo o charla casual.",
    },
    fechaTour: {
      type: Type.STRING,
      description:
        "Fecha del tour o traslado en formato YYYY-MM-DD. Si el mensaje no contiene un día, fecha o referencia temporal inequívoca, devuelve exactamente 'Por confirmar'.",
    },
    horaPickUp: {
      type: Type.STRING,
      description: "Hora de recogida (ej. '07:30 AM', '14:00'). Si no se indica, 'Por confirmar'.",
    },
    nombreCliente: {
      type: Type.STRING,
      description: "Nombre completo del pasajero principal.",
    },
    telefonoCliente: {
      type: Type.STRING,
      description: "Teléfono o WhatsApp del cliente si aparece; si no, cadena vacía.",
    },
    hotelPuntoEncuentro: {
      type: Type.STRING,
      description: "Nombre del hotel, resort, Airbnb, aeropuerto o punto de encuentro en Punta Cana / Bávaro.",
    },
    habitacion: {
      type: Type.STRING,
      description: "Número de habitación o villa si aparece; si no, 'N/A'.",
    },
    excursion: {
      type: Type.STRING,
      description: "Nombre de la excursión o servicio (ej. Isla Saona, Buggies Macao, Catalina, Transfer PUJ).",
    },
    adultos: {
      type: Type.INTEGER,
      description: "Cantidad de adultos (mínimo 1 si no se especifica).",
    },
    ninos: {
      type: Type.INTEGER,
      description: "Cantidad de niños (0 si no hay).",
    },
    infantes: {
      type: Type.INTEGER,
      description: "Cantidad de infantes/bebés (0 si no hay).",
    },
    vendedor: {
      type: Type.STRING,
      description: "Nombre del vendedor, agencia o promotor. Si no se indica, 'Sin asignar'.",
    },
    precioTotal: {
      type: Type.NUMBER,
      description: "Monto total de la reserva (0 si no se menciona).",
    },
    abonado: {
      type: Type.NUMBER,
      description: "Monto ya pagado o depositado por el cliente (0 si no pagó nada aún).",
    },
    saldoPendiente: {
      type: Type.NUMBER,
      description: "Monto pendiente por cobrar al abordar o liquidar por el vendedor (precioTotal - abonado).",
    },
    moneda: {
      type: Type.STRING,
      description: "Moneda del cobro: 'USD', 'DOP' o 'EUR'. Por defecto 'USD'.",
    },
    metodoPago: {
      type: Type.STRING,
      description: "Ej: 'Cash al abordar', 'Transferencia', 'Link de pago', 'Por cobrar vendedor', 'Pagado'.",
    },
    notas: {
      type: Type.STRING,
      description: "Cualquier observación adicional (vuelo, idioma, silla de bebé, restricciones).",
    },
  },
  required: [
    "isReservation",
    "fechaTour",
    "horaPickUp",
    "nombreCliente",
    "telefonoCliente",
    "hotelPuntoEncuentro",
    "habitacion",
    "excursion",
    "adultos",
    "ninos",
    "infantes",
    "vendedor",
    "precioTotal",
    "abonado",
    "saldoPendiente",
    "moneda",
    "metodoPago",
    "notas",
  ],
};

const reservationBatchSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    reservations: {
      type: Type.ARRAY,
      description:
        "Una entrada por cada reserva independiente encontrada en el mensaje. Usa una lista vacía si no hay reservas.",
      items: singleReservationSchema,
    },
  },
  required: ["reservations"],
};

export async function parseWhatsAppReservation(
  rawText: string,
  senderFallback: string
): Promise<ParsedReservation[]> {
  const todayStr = getDominicanDate();

  const prompt = `Eres el asistente operativo de "JAC Tour and Transfers" en Punta Cana, República Dominicana.
Analiza el mensaje copiado de WhatsApp y extrae todas las reservas turísticas independientes que contenga.

Reglas:
- Devuelve una entrada separada en reservations por cada reserva o cliente independiente. No combines varias reservas en una sola.
- Si el mensaje contiene una sola reserva, devuelve un arreglo con una entrada.
- Si el mensaje no contiene ninguna reserva, devuelve reservations como arreglo vacío.
- Fecha actual de referencia: ${todayStr}.
- Para cada reserva, devuelve fechaTour en formato YYYY-MM-DD únicamente cuando esa reserva indica explícitamente un día o una referencia temporal ("hoy", "mañana", "pasado mañana", día de la semana, fecha con números o mes).
- Si una reserva no menciona cuándo se realizará el tour o traslado, usa exactamente "Por confirmar". Nunca uses la fecha actual como valor predeterminado.
- Si el mensaje no menciona quién es el vendedor, usa: "${senderFallback}".
- Normaliza nombres de hoteles conocidos de Punta Cana / Bávaro / Cap Cana / Uvero Alto si vienen abreviados.
- Si el texto dice "Pendiente: 50" o "Cobra chofer 50", colócalo en saldoPendiente y reflejalo en metodoPago.
- No inventes datos que no aparezcan; usa los valores por defecto indicados en el esquema.

Mensaje de WhatsApp:
"""
${rawText}
"""`;

const candidates = [
    "gemini-3.6-flash",
    "gemini-3.1-flash-lite",
    "gemini-3.7-flash",
    "gemini-3.5-flash",
    "gemini-3.8-flash",
  ];

  let lastError: unknown;

  for (const modelName of candidates) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: reservationBatchSchema,
          temperature: 0.1,
        },
      });

      const jsonText = response.text || "null";
      const parsed: unknown = JSON.parse(jsonText);

      if (
        typeof parsed !== "object" ||
        parsed === null ||
        !("reservations" in parsed) ||
        !Array.isArray(parsed.reservations) ||
        !parsed.reservations.every(isParsedReservation)
      ) {
        throw new Error("La respuesta del modelo no contiene una lista válida de reservas.");
      }

      return parsed.reservations
        .filter((reservation) => reservation.isReservation)
        .map((reservation) => ({
          ...reservation,
          fechaTour: isValidISODate(reservation.fechaTour)
            ? reservation.fechaTour
            : "Por confirmar",
        }));
    } catch (err) {
      lastError = err;
      console.warn(`Modelo ${modelName} ocupado, pasando al siguiente...`);
    }
  }

  throw lastError;
}

function isParsedReservation(value: unknown): value is ParsedReservation {
  if (typeof value !== "object" || value === null) return false;

  const reservation = value as Record<string, unknown>;
  const stringFields: (keyof ParsedReservation)[] = [
    "fechaTour",
    "horaPickUp",
    "nombreCliente",
    "telefonoCliente",
    "hotelPuntoEncuentro",
    "habitacion",
    "excursion",
    "vendedor",
    "moneda",
    "metodoPago",
    "notas",
  ];
  const numberFields: (keyof ParsedReservation)[] = [
    "adultos",
    "ninos",
    "infantes",
    "precioTotal",
    "abonado",
    "saldoPendiente",
  ];

  return (
    typeof reservation.isReservation === "boolean" &&
    stringFields.every((field) => typeof reservation[field] === "string") &&
    numberFields.every(
      (field) =>
        typeof reservation[field] === "number" &&
        Number.isFinite(reservation[field])
    )
  );
}

function getDominicanDate(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Santo_Domingo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value || "";

  return `${part("year")}-${part("month")}-${part("day")}`;
}

function isValidISODate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}