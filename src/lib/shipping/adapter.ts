export type CarrierCode = 'aramex' | 'smsa' | 'dhl';

export interface CarrierAdapterStatus {
  code: CarrierCode;
  nameEn: string;
  nameAr: string;
  configured: boolean;
  requiredEnvVars: string[];
  supportedCountries: string[];
}

export function getCarrierAdaptersStatus(): CarrierAdapterStatus[] {
  return [
    {
      code: 'aramex',
      nameEn: 'Aramex GCC Express',
      nameAr: 'أرامكس الخليج السريع',
      configured: Boolean(process.env['ARAMEX_API_KEY']),
      requiredEnvVars: ['ARAMEX_API_KEY'],
      supportedCountries: ['SA', 'AE', 'KW', 'QA', 'BH', 'OM'],
    },
    {
      code: 'smsa',
      nameEn: 'SMSA Express (KSA & GCC)',
      nameAr: 'سمسا إكسبريس',
      configured: Boolean(process.env['SMSA_API_KEY']),
      requiredEnvVars: ['SMSA_API_KEY'],
      supportedCountries: ['SA', 'AE', 'KW', 'BH'],
    },
    {
      code: 'dhl',
      nameEn: 'DHL Express Middle East',
      nameAr: 'دي إتش إل الشرق الأوسط',
      configured: Boolean(process.env['DHL_API_KEY']),
      requiredEnvVars: ['DHL_API_KEY'],
      supportedCountries: ['SA', 'AE', 'KW', 'QA', 'BH', 'OM'],
    },
  ];
}
