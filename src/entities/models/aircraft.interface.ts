export interface AircraftRaw {
  hex:        string;
  flight?:    string | null;
  squawk?:    string | null;
  alt_geom?:  number | string | null;
  alt_baro?:  number | string | null;
  gs?:        number | null;
  track?:     number | null;
  baro_rate?: number | null;
  vert_rate?: number | null;
  lat?:       number | null;
  lon?:       number | null;
  rssi?:      number | null;
  messages?:  number | null;
  seen?:      number | null;
  ground?:    boolean | null;
  on_ground?: boolean | null; // ADSB.fi usa on_ground
  category?:  string | null;  // A7 = helicóptero
  t?:         string | null;  // ICAO aircraft type code (e.g. "A139", "EC35")
  r?:         string | null;  // aircraft registration (formatted, e.g. "PS-NPC")
}
 
export interface AircraftDB {
  id?:            number | null;
  icao_hex:       string;
  first_seen?:    Date;
  last_seen?:     Date;
  last_callsign?: string | null;
  last_squawk?:   string | null;
}

export interface Dump1090Response {
  aircraft?: AircraftRaw[]; // dump1090
  ac?:       AircraftRaw[]; // adsb.fi
  messages?: number;
  now?:      number;
}