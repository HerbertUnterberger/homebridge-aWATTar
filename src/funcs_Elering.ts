import { DateTime } from 'luxon';
import { getAreaTimezone } from './settings';
import axios from 'axios';
import { Logger, PlatformConfig } from 'homebridge';

interface AwattarMarketPrice {
  start_timestamp: number;
  marketprice: number;
}

export async function eleringEE_getNordpoolData(log: Logger, config: PlatformConfig) {
  const area = config.area === 'DE' ? 'DE' : 'AT';
  const timezone = getAreaTimezone(area);
  const start = DateTime.now().setZone(timezone).startOf('day').toUTC().toMillis();
  // Request the complete current and following local day; end is exclusive.
  const end = DateTime.now().setZone(timezone).startOf('day').plus({ days: 2 }).toUTC().toMillis();
  const baseUrl = area === 'DE' ? 'https://api.awattar.de' : 'https://api.awattar.at';
  const url = `${baseUrl}/v1/marketdata?start=${start}&end=${end}`;

  try {
    const response = await axios.get(url, { timeout: 15000 });
    if (response.status !== 200 || !Array.isArray(response.data?.data)) {
      log.warn(`aWATTar ${area} API returned an unexpected response (HTTP ${response.status}).`);
      return null;
    }

    const convertedData = eleringEE_convertDataStructure(response.data.data, config);
    log.info(`Received ${convertedData.length} hourly market prices from aWATTar ${area}.`);
    return convertedData;
  } catch (error) {
    log.error(`aWATTar ${area} API request failed: ${error}`);
    return null;
  }
}

export function eleringEE_convertDataStructure(
  data: AwattarMarketPrice[],
  config: PlatformConfig,
) {
  const decimalPrecision = config.decimalPrecision ?? 1;
  const timezone = getAreaTimezone(config.area);

  return data
    .map(item => {
      const date = DateTime.fromMillis(item.start_timestamp, { zone: timezone });
      return {
        day: date.toFormat('yyyy-MM-dd'),
        hour: date.hour,
        price: parseFloat((item.marketprice / 10).toFixed(decimalPrecision)),
        // Keep the UTC interval identity: local clock hours repeat when DST ends.
        timestamp: item.start_timestamp,
      };
    })
    .sort((a, b) => a.timestamp - b.timestamp);
}
