# homebridge-aWATTar #

[![NPM Version](https://img.shields.io/npm/v/homebridge-awattar)](https://www.npmjs.com/package/homebridge-awattar/v/latest)
[![NPM Downloads](https://img.shields.io/npm/dw/homebridge-awattar)](https://www.npmjs.com/package/homebridge-awattar?activeTab=versions)
![NPM License](https://img.shields.io/npm/l/homebridge-awattar)
[![donate](https://badgen.net/badge/paypal/donate/003087?icon=https://simpleicons.now.sh/paypal/fff)](https://paypal.me/herbertunterberger?country.x=AT&locale.x=de_DE)

If your electricity is billed based on hourly rates through a smart meter, this plugin enables you to automate power-intensive appliances in accordance with aWATTar pricing levels. For example, this could apply to:

- Car charging
- House heating or cooling devices
- Power-wall (to balance electricity costs)
- Washer-dryer
- Water heater (a.k.a boiler)

Currently, this plugin supports the following aWATTar electricity market areas:

- Austria (AT)
- Germany (DE)

## How To Install ##

First, complete the [Homebridge setup](https://homebridge.io/how-to-install-homebridge). Next, install the `homebridge-awattar` plugin by using the Homebridge Plugins Manager.

## Available Accessories ##

Plugin exposes the below described 'virtual' accessories:

1. `hourlyTickerSwitch`: A switch that cycles ON and OFF every hour. Use it in 'An Accessory is Controlled' event on HomeKit automation. Then check for desired price/levels further on automation logic;

1. `currentPrice`: A Light Sensor representing the current hour's electricity price in Euro cents (1 LUX = 1 cent). Due to HomeKit limitation, the minimal value is 0.0001, even if the actual price is 0 or negative.

1. `cheapestHour`: Motion Sensor goes into 'motion detected' state if current hour electricity price ranks cheapest in the day. There can be more than one cheapest hours in the event of repeated same-price occurrences;

1. `cheapest4Hours` to `cheapest12Hours` (optional on Plugin Config): A series of Motion Sensors which trigger a 'motion detected' state when the current hour's electricity price ranks among the cheapest of the day. The count can exceed the specified number in the event of repeated same-price occurrences;

1. `cheapest5HoursConsec` (optional on Plugin Config): This Motion Sensor triggers during the 5 consecutive lowest-priced electricity hours ensuring energy-intensive appliances can operate uninterrupted for a stretch of 5 hours. Note more details about its [calculation below](#cheapest-consecutive-hours-calculation-logic).

1. `priciestHour`: This Motion Sensor triggers 'motion detected' when the following conditions are met:
    - Current hour price is most expensive of the day;
    - OR current hour price is within 10% difference from most expensive hour;
    - OR current hour price exceeds configured 'Excessive Price Margin Above Median' value (default 200%);
    - AND all of above exceeds configured 'Minimum Price Threshold for Priciest Hour(s)' value (default 0).

1. `currentHour` (optional on Plugin Config): Temperature sensor (possible values 0-23 (local market time)) denoting current hour of the day (24h format). Eliminates 'current hour' scripting needed on HomeKit rules.

## HomeKit Automation Examples ##

Here are a few automation examples, based on real-life use cases. Please note, the names of the accessories from the `homebridge-aWATTar` plugin have been renamed to improve readability.

| Water heater | Floor heater | Car charging |
| --------- | --------- | --------- |
| ![Boiler1](images/boiler1.png) | ![Floor1](images/floor1.png)  | ![Car1](images/car1.png)   |
| ![Boiler2](images/boiler2.png)  | ![Floor2](images/floor2.png)  | ![Car2](images/car2.png)  |

Have you devised an ingenious automation making the most out of this plugin? Don't keep it to yourself - [share it using this form](https://github.com//HerbertUnterberger/homebridge-aWATTar/issues/new)!

## Cheapest Consecutive Hours Calculation Logic ##

Motion sensor `cheapest5HoursConsec` calculation logic is the following:

### If 'Dynamic Cheapest Consecutive Hours' is **Disabled** in Plugin Config ###

- **At 00:00 (midnight)**: Recalculated using the pricing information of the new day.

### If 'Dynamic Cheapest Consecutive Hours' is **Enabled** in Plugin Config ###

- **At 18:00 (6PM)**: If the cheapest 5 consecutive hours occurs later in the evening, the computation includes 0AM-6AM period from the next day. This could potentially *shift* the 5-hour period of cheapest price from the evening to the next day's early morning, aiming for maximum cost efficiency.

- **At 00:00 (midnight)**: If the 6PM run did not result in a *shift*, it will recalculate as normal using the pricing information of the new day.

- **At 07:00 (7AM)**: If the 6PM run *shifted* the 5-hour period, a recalculation happens considering the remaining pricing information of the current day.

## If You Own Solar Power Plant ##

If you own solar power plant and it covers all of your household needs during specific daytime hours in month of June then configure the plugin accordingly.

Configure your solar plant latitude ([locator here](https://www.latlong.net/)). Then plugin will apply automatic calculation of best solar yield hours in the months of March-September (inclusive). During best solar yield hours aWATTar price is overridden to 0.

## Important Remark About Timezones ##

The plugin selects the correct market timezone automatically: Europe/Vienna for Austria (AT) and Europe/Berlin for Germany (DE). The host system timezone does not need to match. The plugin uses UTC interval timestamps internally so 23-hour and 25-hour daylight-saving transition days are accepted.

The HomeKit `currentHour` sensor and cheapest/priciest-hour sensors expose local clock hours (0-23). When clocks go back in autumn, the repeated local hour has the same displayed hour value in HomeKit, although the current price is selected using its unique UTC interval timestamp.

Please ensure that your system clock is regularly synchronized.

## If You need support with yourHomeKit Automation ##

If You need support with yourHomeKit Automation we are happy to make you an offer based on time expenditure.

[Herbert Unterberger](mailto:office@greenmediaservice.tv?subject=[GitHub]%20Source%20Han%20Sans)

thx to Mantas Segzda

## Note ##

Some Systems may say (Docker): no directory ".cache".
Just add this directory manualy in the homebridge folder.
mkdir .cache
