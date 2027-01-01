# BCS Store Lite

For BMW head units with iDrive 7 or iDrive 8 (MGU). It activates your car with BCS Automotive Solutions, then installs the full BCS Store.

1. In your car's Store, add the source `bcs-asia/app-store-lite` (channel: Releases; branch main works too) and install **BCS STORE**. Restart the head unit if it asks.
2. Connect the car to the internet and open BCS Store. It shows your **car code**.
3. Send the car code to your installer or the BCS Team.
4. Once BCS has activated the car, press **Check again**, then **Install BCS Store**.

## What it sends

A random install ID, the Store version, iDrive 7 or 8 and the chassis number, to BCS's server, so that BCS can activate the car. The server also sees the car's internet connection and works out its country, region and city.

## Licence

GPL-3.0-or-later (`LICENSE`). The source of BCS Store Lite is in `apps/bcs_store_lite`. The release also has BCS Tools; its source is in [bcs-asia/app-store](https://github.com/bcs-asia/app-store/tree/main/bcs-tools).
