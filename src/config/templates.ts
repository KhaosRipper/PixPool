import type { TemplateDef } from '../domain/types.js';

export const TEMPLATES: readonly TemplateDef[] = [
  { id: 'elegant-wedding', label: 'Elegante Hochzeit' },
  { id: 'vibrant-birthday', label: 'Fröhliche Geburtstagsparty' },
  { id: 'corporate-event', label: 'Firmenevent' },
  { id: 'modern-minimal', label: 'Modern & Minimalistisch' },
  { id: 'rustikales-fest', label: 'Rustikales Fest' },
  { id: 'bunte-party', label: 'Bunte Party' },
  { id: 'bordeaux-gold', label: 'Bordeaux & Gold' },
  { id: 'petrol-koralle', label: 'Petrol & Koralle' },
  { id: 'botanical-garden', label: 'Botanischer Garten' },
  { id: 'midnight-gala', label: 'Mitternachtsgala' },
  { id: 'sunset-boho', label: 'Boho & Sonnenuntergang' },
  { id: 'neon-club', label: 'Neon & Clubnacht' },
  { id: 'polaroid-retro', label: 'Retro & Polaroid' },
  { id: 'winter-wonderland', label: 'Winterzauber' },
];

const TEMPLATE_IDS = new Set(TEMPLATES.map((t) => t.id));

export function isValidTemplate(id: unknown): id is string {
  return typeof id === 'string' && TEMPLATE_IDS.has(id);
}

export function getTemplateLabel(id: string): string {
  return TEMPLATES.find((t) => t.id === id)?.label ?? id;
}
