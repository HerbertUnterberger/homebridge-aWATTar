import { PlatformAccessory, API, PlatformConfig } from 'homebridge';
import { NordpoolPlatform } from './platform';
import { eleringEE_getNordpoolData } from './funcs_Elering';
import { fnc_todayKey } from './settings';

import { DateTime } from 'luxon';
import * as asciichart from 'asciichart';

import {
  getAreaTimezone, PLATFORM_MANUFACTURER, PLATFORM_MODEL, PLATFORM_SERIAL_NUMBER,
  pricing, NordpoolData, SensorType, defaultPricesCache, fnc_tomorrowKey, fnc_currentHour} from './settings';





export class Functions {

  private decimalPrecision = this.platform.config.decimalPrecision ?? 1;
  private excessivePriceMargin = this.platform.config.excessivePriceMargin ?? 200;
  private minPriciestMargin = this.platform.config.minPriciestMargin ?? 0;
  private plotTheChart:boolean = this.platform.config.plotTheChart ?? false;
  private dynamicCheapestConsecutiveHours:boolean = this.platform.config.dynamicCheapestConsecutiveHours ?? false;
  private pricesCache = defaultPricesCache(this.api);
  private lastCalculatedDayKey = '';

  constructor(
    private readonly platform: NordpoolPlatform,
    private readonly accessory: PlatformAccessory,
    private readonly service: SensorType,
    private readonly api: API,
  ) {}

  async initAccessories() {

    this.accessory.getService(this.platform.Service.AccessoryInformation)!
      .setCharacteristic(this.platform.Characteristic.Manufacturer, PLATFORM_MANUFACTURER)
      .setCharacteristic(this.platform.Characteristic.Model, PLATFORM_MODEL)
      .setCharacteristic(this.platform.Characteristic.SerialNumber, PLATFORM_SERIAL_NUMBER);

    // init light sensor for current price
    this.service.currently = this.accessory.getService('currentPrice') || this.accessory.addService(
      this.platform.Service.LightSensor, 'currentPrice', 'currentPrice');

    // set default price level
    if (this.service.currently) {
      this.service.currently.getCharacteristic(this.platform.Characteristic.CurrentAmbientLightLevel)
        .updateValue(pricing.currently);
    }

    // init light sensor for current price Negative
    this.service.currentlyNeg = this.accessory.getService('currentPriceNegative') || this.accessory.addService(
      this.platform.Service.LightSensor, 'currentPriceNegative', 'currentPriceNegative');

    // set default price level Negative
    if (this.service.currentlyNeg) {
      this.service.currentlyNeg.getCharacteristic(this.platform.Characteristic.CurrentAmbientLightLevel)
        .updateValue(pricing.currently);
    }

    // hourly ticker
    this.service.hourlyTickerSwitch = this.accessory.getService('hourlyTickerSwitch') || this.accessory.addService(
      this.platform.Service.Switch, 'hourlyTickerSwitch', 'hourlyTickerSwitch');

    // current hour as temperature sensor
    if ( this.platform.config['currentHour'] !== undefined && this.platform.config['currentHour'] ) {
      this.service.currentHour = this.accessory.getService('currentHour') || this.accessory.addService(
        this.platform.Service.TemperatureSensor, 'currentHour', 'currentHour');

      if (this.service.currentHour) {
        this.service.currentHour.getCharacteristic(this.platform.Characteristic.CurrentTemperature)
          .updateValue(fnc_currentHour(this.platform.config.area));
      }
    } else {
      const currentHourService = this.accessory.getService('currentHour');
      if (currentHourService !== undefined) {
        this.accessory.removeService(currentHourService);
        this.platform.log.debug('Accessory currentHour removed according to Plugin Config');
      }
    }

    // turn OFF hourly ticker if its turned on by schedule or manually
    if (this.service.hourlyTickerSwitch) {
      this.service.hourlyTickerSwitch.getCharacteristic(this.platform.Characteristic.On)
        .on('set', (value, callback) => {
          if(value) {
            // If switch is manually turned on, start a timer to switch it back off after 1 second
            setTimeout(() => {
              this.service.hourlyTickerSwitch!.updateCharacteristic(this.platform.Characteristic.On, false);
            }, 1000);
          }
          callback(null);
        });
    }

    // init virtual occupancy sensors for price levels
    for (const key of Object.keys(this.service)) {
      if (/^(cheapest|priciest)/.test(key)) {

        const accessoryService = this.accessory.getService(`${key}`);

        if ( this.platform.config[key] !== undefined && !this.platform.config[key] ) {
          if ( accessoryService !== undefined ) {
            this.accessory.removeService(accessoryService);
            this.platform.log.debug(`Accessory ${key} removed according to Plugin Config`);
          } else {
            this.platform.log.debug(`Accessory ${key} skipped according to Plugin Config`);
          }
          continue;
        }

        this.service[key] = accessoryService
        || this.accessory.addService(this.platform.Service.OccupancySensor, `${key}`, key);

        if ( this.service[key] ) {
            this.service[key]!
              .getCharacteristic(this.platform.Characteristic.OccupancyDetected)
              .setValue(this.platform.Characteristic.OccupancyDetected.OCCUPANCY_NOT_DETECTED);
        }

      }
    }
    // make sure accessories cache on homebridge gets updated
    this.platform.api.updatePlatformAccessories([this.accessory]);
  }

  async pullNordpoolData() {
    // if (this.platform.config.area.match(/^(LT|LV|EE|FI|AT)$/) )
    {
      return eleringEE_getNordpoolData(this.platform.log, this.platform.config);
    }
  }


  async checkSystemTimezone() {
    const area = this.platform.config.area ?? 'AT';
    const timezone = getAreaTimezone(area);
    this.platform.log.debug(`Using ${timezone} timezone for ${area} market area; host timezone is irrelevant.`);
  }

    applySolarOverride(config: PlatformConfig, force: boolean) {
    if (!config.solarOverride || typeof config.solarOverrideJuneHourStart !== 'number' || typeof config.solarOverrideJuneHourEnd !== 'number') {
    return;
    }


    const today = DateTime.now().setZone(getAreaTimezone(config.area));
    if (today.month < 3 || today.month > 9) {
      this.platform.log.warn('Solar power plant override applies in March-September months only.');
      return;
    }

    const todayKey = fnc_todayKey(config.area);
    if ( !force && this.pricesCache.getSync(`solarOverrideApplied_${todayKey}`) ) {
      return;
    }

    const latitude = config.latitude || 55;

    const daysDifference = today.diff(
      DateTime.fromObject({ year: today.year, month: 6, day: 24 }, { zone: today.zone }), 'days').days;

    const solarOffsetMinutes = Math.abs(daysDifference) * (1.6 + 0.04 * (latitude - 55));

    const solarOverrideJuneHourStart = DateTime.fromObject({ hour: config.solarOverrideJuneHourStart }, { zone: today.zone })
      .plus({ minutes: solarOffsetMinutes });
    const solarOverrideJuneHourStartDecimal = Math.round(
      solarOverrideJuneHourStart.hour + solarOverrideJuneHourStart.minute / 60,
    );

    // one hour added, to make configured value 'inclusive'
    const solarOverrideJuneHourEnd = DateTime.fromObject({ hour: config.solarOverrideJuneHourEnd+1 }, { zone: today.zone })
      .minus({ minutes: solarOffsetMinutes });
    const solarOverrideJuneHourEndDecimal = Math.round(
      solarOverrideJuneHourEnd.hour + solarOverrideJuneHourEnd.minute / 60,
    );

    if (solarOverrideJuneHourStartDecimal < solarOverrideJuneHourEndDecimal) {
      this.platform.log.debug(`solarOffsetMinutes: ${solarOffsetMinutes}`);
      this.platform.log.debug(`solarOverrideJuneHourStart: ${solarOverrideJuneHourStart.toJSON()}`);
      this.platform.log.debug(`solarOverrideJuneHourEnd: ${solarOverrideJuneHourEnd.toJSON()}`);
      this.platform.log.warn(
        `Hours from ${solarOverrideJuneHourStartDecimal} to ${solarOverrideJuneHourEndDecimal - 1} (inclusive) are overridden ` +
          'price values to 0 because of solar plant settings.',
      );

      for (const interval of pricing.today) {
        if (interval.hour >= solarOverrideJuneHourStartDecimal && interval.hour < solarOverrideJuneHourEndDecimal) {
          interval.price = 0;
        }
      }
    }
    this.pricesCache.set(todayKey, pricing.today);
    this.pricesCache.set(`solarOverrideApplied_${todayKey}`, true);
  }

  getCheapestHoursToday() {

    // make sure these arrays are empty on each (new day) re-calculation
    for (const key of Object.keys(pricing)) {
      if (!/^(cheapest|priciest|cheapest5HoursConsec)/.test(key)) {
        continue;
      }
      pricing[key] = [];
    }

    const sortedPrices = [...pricing.today].sort((a, b) => a.price - b.price);
    const middle = Math.floor(sortedPrices.length / 2);
    const median = sortedPrices.length % 2 === 0
      ? (sortedPrices[middle - 1].price + sortedPrices[middle].price) / 2
      : sortedPrices[middle].price;
    pricing.median = parseFloat(median.toFixed(this.decimalPrecision));

    pricing.today
      .map((price) => ({ value: price.price, hour: price.hour }))
      .forEach(({ value, hour }) => {
        if (value <= sortedPrices[0].price) {
          pricing.cheapestHour.push(hour);
        }
        if (value <= sortedPrices[Math.min(1, sortedPrices.length - 1)].price) {
          pricing.cheapest2Hours.push(hour);
        }
        if (value <= sortedPrices[Math.min(2, sortedPrices.length - 1)].price) {
          pricing.cheapest3Hours.push(hour);
        }
        if (value <= sortedPrices[Math.min(3, sortedPrices.length - 1)].price) {
          pricing.cheapest4Hours.push(hour);
        }
        if (value <= sortedPrices[Math.min(4, sortedPrices.length - 1)].price) {
          pricing.cheapest5Hours.push(hour);
        }
        if (value <= sortedPrices[Math.min(5, sortedPrices.length - 1)].price) {
          pricing.cheapest6Hours.push(hour);
        }
        if (value <= sortedPrices[Math.min(6, sortedPrices.length - 1)].price) {
          pricing.cheapest7Hours.push(hour);
        }
        if (value <= sortedPrices[Math.min(7, sortedPrices.length - 1)].price) {
          pricing.cheapest8Hours.push(hour);
        }
        if (value <= sortedPrices[Math.min(8, sortedPrices.length - 1)].price) {
          pricing.cheapest9Hours.push(hour);
        }
        if (value <= sortedPrices[Math.min(9, sortedPrices.length - 1)].price) {
          pricing.cheapest10Hours.push(hour);
        }
        if (value <= sortedPrices[Math.min(10, sortedPrices.length - 1)].price) {
          pricing.cheapest11Hours.push(hour);
        }
        if (value <= sortedPrices[Math.min(11, sortedPrices.length - 1)].price) {
          pricing.cheapest12Hours.push(hour);
        }
        // last element
        if (
          (value >= (sortedPrices[sortedPrices.length-1].price * 0.9) || value >= pricing.median * this.excessivePriceMargin/100)
                && !pricing.cheapest12Hours.includes(hour)
                && value > this.minPriciestMargin
        ) {
          pricing.priciestHour.push(hour);
        }
      });

    this.platform.log.info(`Cheapest hour(s): ${pricing.cheapestHour.join(', ')}`);

    for (let i=4; i<=12; i++) {
      const key = `cheapest${i}Hours`;
      if (this.platform.config[key] !== undefined && this.platform.config[key]) {
        this.platform.log.info(`${i} cheapest hours: ${pricing[key].join(', ')}`);
      }
    }

    if (pricing.priciestHour.length === 0) {
      this.platform.log.info(`Most expensive hour(s): N/A (all hours prices fall below ${this.minPriciestMargin} cents)`);
    } else {
      this.platform.log.info(`Most expensive hour(s): ${pricing.priciestHour.join(', ')}`);
    }

    this.platform.log.info(`Median price today: ${pricing.median} cents`);

    if (this.plotTheChart) {
      this.plotPricesChart().then().catch((error)=> {
        this.platform.log.error('An error occurred plotting the chart for today\'s data: ', error);
      });
    }

  }

  async getCheapestConsecutiveHours(numHours: number, pricesSequence: NordpoolData[] ): Promise<number[]> {
    interface HourSequence {
        startHour: number;
        total: number;
    }

    // if not required on plugin config, just return empty
    if (this.platform.config['cheapest5HoursConsec'] !== undefined && !this.platform.config['cheapest5HoursConsec']) {
      return [];
    }

    // try cached from 2-days calculation - if not avail then calculate fresh
    let retVal = this.pricesCache.getSync('5consecutiveUpdated', []);

    if (retVal === undefined || retVal.length === 0) {
      const hourSequences: HourSequence[] = [];

      for(let i = 0; i <= pricesSequence.length - numHours; i++) {
        const totalSum = pricesSequence.slice(i, i + numHours).reduce((total, priceObj) => total + priceObj.price, 0);
        hourSequences.push({ startHour: i, total: totalSum });
      }

      const cheapestHours = hourSequences.sort((a, b) => a.total - b.total)[0];
      retVal = Array.from({length: numHours}, (_, i) => pricesSequence[cheapestHours.startHour + i].hour);
    }

    this.platform.log.info(
      `Consecutive ${numHours} cheapest hours: ${retVal.join(', ')}`,
    );
    return retVal;
  }

  async plotPricesChart(){

    const priceData = pricing.today.map(elem => elem.price);

    const chart = asciichart.plot(priceData, {
      padding: '      ', // 6 spaces
      height: 9,
    });

    const lines = chart.split('\n');

    lines.forEach((line: string) => {
      this.platform.log.warn(line);
    });
  }

  setOccupancyByHour(currentHour: number, accessoryName: string) {
    let characteristic = this.platform.Characteristic.OccupancyDetected.OCCUPANCY_NOT_DETECTED;

    if (pricing[accessoryName].includes(currentHour)) {
      characteristic = this.platform.Characteristic.OccupancyDetected.OCCUPANCY_DETECTED;
    }
    const accessoryService = this.service[accessoryName];

    if ( accessoryService !== undefined && accessoryService !== null) {
      accessoryService.setCharacteristic(this.platform.Characteristic.OccupancyDetected, characteristic);
    }
  }

    async analyze_and_setServices(currentHour: number) {
    try {
      const timezone = getAreaTimezone(this.platform.config.area);
      const currentInterval = DateTime.now().setZone(timezone).startOf('hour').toMillis();
      const currentPrice = pricing.today.find(interval => interval.timestamp === currentInterval)
        ?? (pricing.today.every(interval => interval.timestamp === undefined)
          ? pricing.today.find(interval => interval.hour === currentHour)
          : undefined);
      if (pricing.today.length >= 23 && pricing.today.length <= 25 && currentPrice) {
        pricing.currently = currentPrice.price;
      } else {
        this.platform.log.warn('WARN: Unable to determine current hour price because data not available');
        return;
      }

      pricing.currentHour = currentHour;
      if (this.service.currentHour) {
        this.service.currentHour.getCharacteristic(this.platform.Characteristic.CurrentTemperature)
          .updateValue(currentHour);
      }

      this.applySolarOverride(this.platform.config, false);

      const todayKey = fnc_todayKey(this.platform.config.area);
      const isNewDay = this.lastCalculatedDayKey !== todayKey;

      // if new day or cheapest hours not calculated yet
      if (currentHour === 0 || isNewDay || pricing.cheapest4Hours.length === 0) {
        this.getCheapestHoursToday();
        this.lastCalculatedDayKey = todayKey;
      }

      if (
        pricing.cheapest5HoursConsec.length === 0
          || currentHour === 0
          || isNewDay
          || (currentHour === 7 && this.dynamicCheapestConsecutiveHours)
      ) {
        this.getCheapestConsecutiveHours(5, pricing.today).then((retVal) => {
          pricing.cheapest5HoursConsec = retVal;
          this.setOccupancyByHour(currentHour, 'cheapest5HoursConsec');
        }).catch((error) => {
          pricing.cheapest5HoursConsec = []; // make sure its empty in case of error
          this.platform.log.error('An error occurred calculating cheapest 5 consecutive hours: ', error);
        });
      }

      // set current price level on light sensor
      if (this.service.currently) {
        this.service.currently.getCharacteristic(this.platform.Characteristic.CurrentAmbientLightLevel)
          .updateValue(pricing.currently >= 0.0001 ? pricing.currently : 0.0001);
      }

      // set current price Negative level on light sensor
      if (this.service.currentlyNeg) {
        const currentNeg = pricing.currently * -1;
        this.service.currentlyNeg.getCharacteristic(this.platform.Characteristic.CurrentAmbientLightLevel)
          .updateValue(currentNeg >= 0.0001 ? currentNeg : 0.0001);
      }

      // set price levels on relevant occupancy sensors
      for (const key of Object.keys(pricing)) {
        if (!/^(cheapest|priciest)/.test(key)) {
          continue;
        }

        if (!this.service[key] || !Array.isArray(pricing[key])) {
          continue;
        }

        this.setOccupancyByHour(currentHour, key);
      }

      this.platform.log.info(`Hour: ${currentHour}; Price: ${pricing.currently} cents`);

      // toggle hourly ticker in 1s ON
      if (this.service.hourlyTickerSwitch) {
        setTimeout(() => {
          this.service.hourlyTickerSwitch!.setCharacteristic(this.platform.Characteristic.On, true);
        }, 1000);
      }
    } catch (error) {
      this.platform.log.error('An error occurred in analyze_and_setServices: ', error);
    }
  }


  async getCheapestHoursIn2days() {

    // make sure its not allowed to execute if not enabled on plugin config
    if (!this.dynamicCheapestConsecutiveHours){
      return;
    }

    const area = this.platform.config.area ?? 'AT';
    const tomorrowKey = fnc_tomorrowKey(area);
    const currentHour = fnc_currentHour(area);

    let tomorrow = [] as Array<NordpoolData>; tomorrow = this.pricesCache.getSync(tomorrowKey, []);
    let twoDaysPricing = [] as Array<NordpoolData>;

    // DST transition days can contain 23 or 25 hourly intervals.
    if (pricing.today.length < 23 || pricing.today.length > 25 || tomorrow.length < 23 || tomorrow.length > 25) {
      return;
    }

    const timezone = getAreaTimezone(area);
    const currentInterval = DateTime.now().setZone(timezone).startOf('hour').toMillis();
    const currentIndex = pricing.today.findIndex(interval => interval.timestamp === currentInterval);
    const todayIndex = currentIndex >= 0
      ? currentIndex
      : (pricing.today.every(interval => interval.timestamp === undefined)
        ? pricing.today.findIndex(interval => interval.hour === currentHour)
        : -1);
    if (todayIndex < 0) {
      return;
    }
    const remainingHoursToday = pricing.today.slice(todayIndex).map(interval => interval.hour);

    // Check if any of the remaining local clock hours are within the cheapest consecutive hours
    if (pricing.cheapest5HoursConsec.some(hour => remainingHoursToday.includes(hour))) {
      // from the current interval till 6AM tomorrow
      twoDaysPricing = pricing.today.slice(todayIndex).concat(tomorrow.slice(0, 7));
    } else {
      // do nothing, allow recalculate 0AM
      this.pricesCache.remove('5consecutiveUpdated');
      return;
    }

    this.getCheapestConsecutiveHours(5, twoDaysPricing).then((retVal) => {
      pricing.cheapest5HoursConsec = retVal;
      this.setOccupancyByHour(currentHour, 'cheapest5HoursConsec');
      // ttl in seconds till next morning 7am
      const ttl = this.ttlSecondsTill_7AM(area);
      this.pricesCache.set('5consecutiveUpdated', retVal, ttl);
    }).catch((error)=> {
      this.platform.log.error('An error occurred calculating cheapest 5 consecutive hours: ', error);
    });
  }

  ttlSecondsTill_7AM(area?: string) {
    const now = DateTime.now().setZone(getAreaTimezone(area));
    let next7am = now.startOf('day').plus({ hours: 6, minutes: 59 });

    if(now >= next7am) {
      next7am = next7am.plus({ days: 1 });
    }

    return next7am.diff(now, 'seconds').seconds;
  }

}
