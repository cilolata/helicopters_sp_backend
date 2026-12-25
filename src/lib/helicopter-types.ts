/**
 * Designadores de tipo ICAO (Doc 8643) para helicópteros.
 * Usado como terceiro critério de identificação, complementando o registro ANAC
 * e a categoria ADS-B A7.
 */
export const HELICOPTER_TYPE_CODES = new Set([
  // AgustaWestland / Leonardo
  'A109', 'A119', 'A129', 'A139', 'A149', 'A169', 'A189',

  // Airbus Helicopters — designadores legados Aérospatiale/Eurocopter
  'AS32', 'AS35', 'AS50', 'AS55', 'AS65',
  'AS332', 'AS350', 'AS355', 'AS365', 'AS532', 'AS550', 'AS555', 'AS565',
  'EC20', 'EC25', 'EC30', 'EC35', 'EC45', 'EC55',
  'EC120', 'EC130', 'EC135', 'EC145', 'EC155', 'EC175', 'EC225', 'EC725',

  // Airbus Helicopters — designadores H-series (renomeações pós-2015)
  'H125', 'H130', 'H135', 'H145', 'H155', 'H160', 'H175', 'H215', 'H225',

  // Bell
  'B06', 'B47', 'B07',
  'B206', 'B212', 'B214', 'B222', 'B230',
  'B407', 'B412', 'B427', 'B429', 'B430', 'B505', 'B525',

  // Robinson
  'R22', 'R44', 'R66',

  // Sikorsky
  'S55', 'S58', 'S61', 'S64', 'S65', 'S70', 'S76', 'S92',
  'S300', 'S333',
  'UH60',

  // MD Helicopters
  'MD50', 'MD52', 'MD53', 'MD60',
  'MD500', 'MD520', 'MD530', 'MD600', 'MD900', 'MD902',

  // MBB / Kawasaki
  'BK17', 'BO10', 'B105',

  // Mil (presença no Brasil via uso militar/governo)
  'MI2', 'MI8', 'MI17', 'MI24', 'MI26', 'MI34',

  // Outros
  'UH1',  // Bell UH-1 Iroquois
  'NH90', // NHIndustries NH90
  'CH47', // Boeing Chinook
])
