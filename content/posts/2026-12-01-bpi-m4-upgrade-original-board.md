---
layout: post
title: "Upgrade the original Banana Pi M4 to Fedora 45"
date: 2026-12-01T00:29:38+01:00
description: "Download the SPI updater, flash BOPOHA SPI, write a Fedora SD card, and start the original BPI-M4."
tags: [linux, fedora, banana-pi, bpi-m4, spi]
draft: false
---

This guide upgrades the original Banana Pi M4 with RTD1395 and **2 GiB RAM**.
Start with 64-bit Armbian or Ubuntu on the original SD card.
The board must have a working Linux boot NOR device at `/dev/mtd0`.
It must expose the complete 16 MiB chip.

The BPI-SINOVOIP 4.9 / Armbian 5.9 setup runs a vendor SPI loader and a second U-Boot on SD.
BOPOHA SPI uses one U-Boot to load Linux and initramfs from SD.
The new SD card runs Fedora 45 with the BOPOHA Linux 7.x kernel.

You need a Fedora computer, an SD reader, and a second SD card of at least 2 GB.
Keep the original card. Connect the board to Ethernet and keep power connected during the SPI write.

## 1. Install the download tools on the board

Open a root terminal on the running Armbian or Ubuntu board:

```bash
apt-get update &&
apt-get install -y --no-install-recommends ca-certificates curl libarchive-tools
```

## 2. Download, extract, and flash SPI

Run this block in the same board root terminal.
Use `bsdtar` to extract the RPM files.

```bash
mkdir -m 0700 /root/bpi-m4-upgrade &&
cd /root/bpi-m4-upgrade &&
mkdir root &&
curl -fL 'https://download.copr.fedorainfracloud.org/results/vorona/bpi-m4/fedora-45-aarch64/11415333-bpi-m4-spi-tools/bpi-m4-spi-tools-2.1-1.git72db275bd1e8.fc45.aarch64.rpm' -o tools.rpm &&
curl -fL 'https://download.copr.fedorainfracloud.org/results/vorona/bpi-m4/fedora-45-aarch64/11415679-bpi-m4-spi/bpi-m4-spi-2027.01~rc3-11.git834d4a6ccb98.fc45.aarch64.rpm' -o firmware.rpm &&
bsdtar -xf tools.rpm -C root &&
bsdtar -xf firmware.rpm -C root &&
./root/usr/bin/bpi-m4-spi flash 2 /root/bpi-m4-upgrade/update /dev/mtd0 &&
poweroff
```

The updater saves the original SPI in
`/root/bpi-m4-upgrade/update/stage/ORIGINAL.BIN` on the original SD card.
Keep that card for recovery.
If a command fails, stop and keep the board powered on.
If Linux has no whole-chip NOR device, use the
[UART installation guide](https://github.com/BOPOHA/BPI-M4-SPI/blob/main/docs/RECOVERY.md).

## 3. Write the Fedora SD card

Run the next block on your **Fedora computer**, as your regular user.
Insert the second SD card into the reader. Unmount its partitions.
Replace `/dev/sdX` with the whole SD card device.
The command replaces all data on that selected card.

Use your public SSH key in the `cp` command. The example uses `id_ed25519.pub`.

```bash
sudo dnf install -y git make dnf5 rpm util-linux e2fsprogs qemu-user-static-aarch64 &&
sudo systemctl restart systemd-binfmt &&
git clone https://github.com/BOPOHA/BPI-M4-IMAGE.git &&
cd BPI-M4-IMAGE &&
mkdir -p user-config/home/fedora/.ssh &&
cp "$HOME/.ssh/id_ed25519.pub" user-config/home/fedora/.ssh/authorized_keys &&
make flash DEVICE=/dev/sdX
```

`make flash` creates the image from Fedora and COPR RPMs, then writes the card.
Wait for the command to finish before removing the card.

## 4. Start Fedora

Disconnect power from the board. Replace the original SD card with the new Fedora card.
Connect Ethernet, then reconnect power.

Try the IP address from your previous SSH session first.
DHCP can assign a different IP, even when the MAC stays the same.

BOPOHA SPI derives the Ethernet MAC from the SD card's identity.
The same card keeps the same MAC with this loader. A different card can change it.
The MAC used by the original Armbian system can therefore be different.

Look for `bpi-m4` in your router's DHCP client list.
You can also run this command on a computer on the same local network:

```bash
ip neigh
```

Example output with fictional addresses:

```text
192.0.2.10 dev wlan0 lladdr 02:00:00:00:00:10 REACHABLE
192.0.2.20 dev wlan0 INCOMPLETE
192.0.2.1 dev wlan0 lladdr 02:00:00:00:00:01 STALE
```

Match `lladdr` to the board's current Ethernet MAC.
In this example, `02:00:00:00:00:10` has IP `192.0.2.10`.
`INCOMPLETE` means that no MAC was learned for that address.
The list is a local cache. It does not show every device on the network.

If you use the board's UART root terminal, get its current MAC and IP with:

```bash
nmcli -f GENERAL.HWADDR,IP4.ADDRESS device show end0
```

Use the current IP in place of `BOARD_IP`:

```bash
ssh fedora@BOARD_IP
```

The image uses SSH key login. UART at 115200 baud, 8N1 also gives a root terminal.

Please report whether the board boots and SSH connects. Include any error message.
For later updates, use the
[kernel update guide](https://github.com/BOPOHA/BPI-M4-COPR/blob/main/docs/KERNEL-UPDATES.md).
For SPI restoration, use the
[original SPI restoration guide](https://github.com/BOPOHA/BPI-M4-SPI/blob/main/docs/SPI-INSTALL.md#restore-the-exact-original-from-a-stage).
