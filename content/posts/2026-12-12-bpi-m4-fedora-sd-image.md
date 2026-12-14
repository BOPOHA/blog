---
layout: post
title: "Create a Fedora 45 SD image for the original Banana Pi M4"
date: 2026-12-12
lastmod: 2026-12-14
description: "Build a new Fedora SD image on a laptop or desktop, add your SSH key, write and verify the card, and start the original BPI-M4."
tags: [linux, fedora, banana-pi, bpi-m4, sd-card]
draft: false
---

This guide creates a new Fedora 45 SD image for the original Banana Pi M4
with **RTD1395 and 2 GiB DDR4 RAM**. All image preparation and SD card writes
run on a Fedora laptop or desktop computer. The board can remain powered off.

The board needs compatible BOPOHA SPI to start this image. Use the
[recommended SPI USB installation guide]({{< relref "2026-12-02-bpi-m4-spi-usb-recovery.md" >}})
if you have not installed it. That procedure also runs from the computer
and does not need a working U-Boot or Linux system on the board.
Its public-file installation erases factory settings.

[BPI-M4-IMAGE](https://github.com/BOPOHA/BPI-M4-IMAGE) builds the SD image
from Fedora packages and published `vorona/bpi-m4` COPR packages.
It does not compile a kernel or U-Boot. The image has one ext4 root partition
that starts at 1 MiB. BOPOHA U-Boot loads the kernel, DTB, and initramfs
from `/boot/extlinux/extlinux.conf` on that partition.

## Choose Server or Desktop

**Use the default Server image if you do not need a desktop or HDMI.**
It is suitable for services and remote access through SSH.
Server makes almost **2 GiB of RAM available to Linux** on this board.
It does not start the Media firmware or reserve its audio and media buffers.
The kernel and running applications use part of that RAM.
The amount of free RAM is therefore lower than the total available to Linux.

The Xfce Desktop image selects the Media profile. HDMI display and audio
need the board drivers and firmware. Media reserves RAM for that firmware
and its buffers, so Linux has less RAM than in Server mode.
The desktop and its applications use additional RAM.
Bluetooth devices also need the corresponding drivers and software if you
use them. Bluetooth is optional for a desktop; the Media firmware and display
reservations cause the main reduction in RAM available to Linux.

The current Media device tree reserves **248 MiB more RAM than Server**:

| Additional Media reservation | Size |
| --- | --- |
| Audio buffer at `0x02600000` | 12 MiB |
| Media buffer at `0x03200000` | 199 MiB |
| ACPU firmware at `0x0f900000` | 5 MiB |
| Video-output pool at `0x16000000` | 32 MiB |
| **Total** | **248 MiB** |

The board has **2,048 MiB of physical RAM**. After these additional Media
reservations, **1,800 MiB (1.7578125 GiB)** remain before shared boot
reservations and kernel use. This is a memory budget, not a measured Linux
`MemTotal`. The exact Linux total is lower and depends on the kernel build.
Free and available memory also change as applications run.

The sizes come from the
[base board device tree](https://github.com/BOPOHA/BPI-M4-COPR/blob/main/src/linux/board.dts),
[Server overrides](https://github.com/BOPOHA/BPI-M4-COPR/blob/main/src/linux/board-server.dtsi),
and [Media overrides](https://github.com/BOPOHA/BPI-M4-COPR/blob/main/src/linux/media/board-media.dtsi).
The first three reservations are disabled in Server mode. The video-output
pool is added only in Media mode.

Check the exact Linux total in the board terminal after boot:

```sh
awk '/^MemTotal:/ {printf "Linux total: %s KiB (%.3f MiB)\n", $2, $2 / 1024}' /proc/meminfo
free -h
```

Linux reports `MemTotal` in `kB`; this field uses 1,024-byte units.
See [Server and Media memory policy](https://github.com/BOPOHA/BPI-M4-COPR/blob/main/docs/MODES.md).

## 1. Prepare the Fedora computer

Use Fedora 45 on an x86_64 or aarch64 computer with Internet access.
You need an SD reader and an SD card larger than the image.
Use a card of at least 2 GB for the 1 GiB Server image below.
Keep any original working card.

Run the following commands manually in your computer terminal:

```sh
sudo dnf install -y git make dnf5 rpm util-linux e2fsprogs qemu-user-static-aarch64
sudo systemctl restart systemd-binfmt
```

QEMU runs ARM64 RPM installation scripts on Intel or AMD computers.
Allow free disk space for the image, package downloads, and temporary files.

Run the remaining computer commands in the same terminal.
Clone the repository as your regular user:

```sh
git clone https://github.com/BOPOHA/BPI-M4-IMAGE.git
cd BPI-M4-IMAGE
```

## 2. Add your SSH public key

The default account is `fedora`. Add your public key before building:

```sh
mkdir -p user-config/home/fedora/.ssh
cp "$HOME/.ssh/id_ed25519.pub" user-config/home/fedora/.ssh/authorized_keys
```

Replace the source path if your public key has another name.
Copy only the public key. Keep the private key on your computer.
If you need a new key, run `ssh-keygen -t ed25519` on the computer first.

Files in `user-config/` replace the corresponding default files from
`system-config/`. The builder copies them after package installation and
account creation. It sets ownership and SSH file permissions for `fedora`.
Git ignores personal configuration.

The default image uses DHCP Ethernet and the Server profile.
Root and user passwords are locked. SSH requires your public key.
The image enables UART root autologin and passwordless sudo for `wheel`.
SELinux is disabled. See the
[configuration guide](https://github.com/BOPOHA/BPI-M4-IMAGE/blob/main/docs/CONFIGURATION.md)
for changes to these settings.

## 3. Build a new image

Run Make as your regular user. It uses sudo to create the filesystem.
**Set `IMAGE_SIZE` for the image contents, not for the full SD card capacity.**
Use a size slightly larger than the space needed by the installed files.
Allow space for ext4 metadata and temporary package files during the build.
A smaller image takes less time to write with `dd` and to verify with `cmp`.
`dd` writes the complete image file, including unused filesystem space.

The base Server image uses `1G` by default. Start with that size for the
standard package set. Increase it if extra packages need more space.
For example, use `IMAGE_SIZE=1536M` for a 1.5 GiB image.
If a build runs out of space, stop and build a larger image at a new path.
After first boot, [expand the partition and filesystem](#6-expand-the-root-filesystem)
to use the remaining card capacity in one operation.

This command creates an image file on the computer:

```sh
sd_image="out/fedora-bpi-m4-$(date +%Y%m%d-%H%M%S).img"
make build IMAGE="$sd_image" IMAGE_SIZE=1G
```

Wait for successful completion and `Created` followed by the image path.
The builder creates a temporary `.tmp` file beside the final image.
It saves the final image only after the build, unmount, and loop-device
cleanup succeed. Do not write a `.tmp` file to a card.

Save a checksum for the completed image:

```sh
sha256sum "$sd_image" > "$sd_image.sha256"
sha256sum --check "$sd_image.sha256"
```

Require `OK`. This checksum identifies the local image. The card comparison
in step 4 checks the written bytes.

A nonempty image at the selected path is reused. To apply configuration
changes or get newer packages, run the build block again with a new image
name. The timestamp provides a new name when you run it at a later time.
The repository default is `out/fedora-bpi-m4.img` with size `1G`.
This guide selects a new path and keeps the default Server image size.

### Optional: build an Xfce desktop image

Use this block instead of the Server build block if you want a desktop:

```sh
sd_image="out/fedora-bpi-m4-xfce-$(date +%Y%m%d-%H%M%S).img"
make build IMAGE="$sd_image" IMAGE_SIZE=8G EXTRA_PACKAGES=bpi-m4-meta-xfce
sha256sum "$sd_image" > "$sd_image.sha256"
sha256sum --check "$sd_image.sha256"
```

Use a card of at least 16 GB for this 8 GiB image.
The desktop package set needs a larger image than Server.
The `8G` value is a starting size, not a requirement to fill the card.
You can reduce it if your selected packages fit with sufficient free space
for the build. Expand the filesystem after first boot as in step 6.

The package installs Xfce, Labwc, audio support, and Falkon.
The image setup helper downloads checked vendor firmware and selects the
Media profile. The desktop starts as `fedora` without a login prompt.
It uses software rendering. Hardware video decoding is not implemented.
See [desktop support](https://github.com/BOPOHA/BPI-M4-COPR/blob/main/docs/DESKTOP.md).

## 4. Select, write, and verify the SD card

Insert the card into the computer reader. Identify it with:

```sh
lsblk -o NAME,PATH,TYPE,SIZE,FSTYPE,MOUNTPOINTS,MODEL
```

Replace `/dev/sdX` below with the selected **whole SD card device**.
Do not use a partition such as `/dev/sdX1` or an internal disk.
The write replaces all data on the selected card.

Unmount every mounted partition on that card. For example, run this command
manually if the selected card has a mounted partition at `/dev/sdX1`:

```sh
sudo umount /dev/sdX1
```

Repeat for each mounted partition. Run `lsblk` again and require empty
mount points for the card and its partitions.
Check the image size and card capacity in bytes:

```sh
stat -c %s "$sd_image"
lsblk -bdnro SIZE /dev/sdX
```

The card capacity must be at least the image size.
Keep the image path in `sd_image` from step 3.
Run these commands manually in your computer terminal:

```sh
sudo dd if=/dev/sdX of=/dev/null bs=1M count=64 iflag=direct,fullblock status=none &&
sudo dd if="$sd_image" of=/dev/sdX bs=4M oflag=direct conv=fsync,notrunc status=progress
```

The first command reads 64 MiB from the card. A failed read stops the write.
The second command writes the image and synchronizes the data.
Wait for successful completion. Then compare the written bytes:

```sh
sudo cmp -n "$(stat -c %s "$sd_image")" "$sd_image" /dev/sdX
```

No output and exit status zero mean that the image bytes match.
If reading, writing, or comparison fails, stop and check the card and reader.
Do not start the board with an incomplete image.

If you use a USB hub, check its power and cable after an I/O error.
Connect the reader directly to the computer if necessary.
Correct the connection and check the selected device again before you repeat
the write. Require successful completion and a successful comparison.

### Build and flash demo

![Terminal demo: add an SSH public key, build a 1 GiB image, and write and verify a 32 GB SD card](/images/bpi-m4-sd-image-build.gif)

This animation uses sample output. It shows SSH public key setup, a full-size
SD partition, the image build, a failed write, a connection check, and a
successful retry with a readback comparison.
The example card reports `29.2G` before and after the write.
Its root partition changes from `29.2G` to `1023M`.
The 1 GiB image uses 1 MiB before the partition start.
The animation uses the repository's default image path.
The commands in this guide use a new image path for each build.

## 5. Start the board and connect

Complete the
[SPI USB installation]({{< relref "2026-12-02-bpi-m4-spi-usb-recovery.md" >}})
first if the board still has its original SPI loader.
The original BPI-SINOVOIP loader uses a different two-stage SD setup.

Use this board reference to find UBOOT KEY and SW2:

![Banana Pi M4 top and underside: UBOOT KEY and SW2 Boot SEL Switch](https://docs.banana-pi.org/picture/banana_pi_bpi-m4_interface.jpg)

Image source: [Banana Pi documentation](https://docs.banana-pi.org/picture/banana_pi_bpi-m4_interface.jpg).
UBOOT KEY is on the top, beside INSTALL KEY. SW2 is on the underside,
beside the microSD slot, and is labelled **Boot SEL Switch** in the image.
The image shows a 1 GB model. This guide requires the 2 GiB DDR4 model.
Use the board markings to select SW2 position 0 for normal boot or 1 for
forced USB rescue. Follow the USB guide before changing the switch for recovery.

With board power disconnected, insert the verified Fedora card.
Set **SW2 to 0**. Connect Ethernet and disconnect USB data.
Connect board power without holding UBOOT KEY.
UART at 115200 baud, 8N1 is optional for boot messages and a root terminal.

Find `bpi-m4` in the router DHCP client list.
BOPOHA SPI derives the Ethernet MAC address from the SD card identity.
A different card can change the MAC address and DHCP address.
If you use UART, find the Ethernet interface and IP address with:

```sh
nmcli device status
nmcli -f GENERAL.HWADDR,IP4.ADDRESS device show BOARD_INTERFACE
```

Replace `BOARD_INTERFACE` with the Ethernet interface shown by the first command.
On your computer, replace `BOARD_IP` with the current board IP address:

```sh
ssh fedora@BOARD_IP
```

SSH uses the public key that you added before the build.
Check the running system in the board terminal:

```sh
uname -r
bpi-m4-bootctl verify
systemctl --failed
df -h /
```

## 6. Expand the root filesystem

The root filesystem initially uses only the space inside the small image.
After first boot, expand it once to use the remaining SD card capacity.
Expansion is manual. It normally works while the root filesystem is mounted
and does not require another SD card write.
In the board terminal, check the root device and card:

```sh
findmnt -no SOURCE,FSTYPE,OPTIONS /
lsblk -o NAME,TYPE,SIZE,FSTYPE,MOUNTPOINTS
```

The commands below require an ext4 root at `/dev/mmcblk0p1` and the SD card
at `/dev/mmcblk0`. Stop if the mapping is different.
Run this command manually in the board terminal to grow the partition
and filesystem in one operation. `resize2fs` runs only if `growpart` succeeds:

```sh
sudo growpart /dev/mmcblk0 1 && sudo resize2fs /dev/mmcblk0p1
```

After successful completion, check the new capacity:

```sh
lsblk
df -h /
```

Keep the partition start unchanged. If Linux cannot refresh the mounted
partition size after successful partition growth, restart the board.
Then run `sudo resize2fs /dev/mmcblk0p1`.
The filesystem UUID stays unchanged.

## 7. Check the running system over UART

![UART demo: U-Boot, Fedora boot, SD expansion, four CPUs, RAM, package installation, USB, Ethernet, and reboot](/images/bpi-m4-sd-image-uart.gif)

This animation uses selected output captured from the 2 GiB BPI-M4.
Delays and repeated progress lines are shortened.
It shows the U-Boot extlinux menu, Linux startup, and Fedora UART root login.
It then shows SD expansion, package installation, hardware checks, network
traffic, and the return to U-Boot after reboot.
The CPU, RAM, and later disk usage section comes from a second capture as
`fedora`. Real MAC addresses and captured IP addresses are removed.
The board interface name `end0` stays visible.

### CPU, RAM, and SD capacity

Check these values in the board terminal:

```sh
cat /proc/cpuinfo
free -h
df -h /
```

The capture contains these results:

| Check | Captured result |
| --- | --- |
| CPU count | Four processor entries: `0`, `1`, `2`, and `3`. |
| Physical RAM | U-Boot reports `2 GiB`. |
| Linux RAM total | `free -h` reports `1.9Gi`. |
| RAM use in the later capture | `89Mi` used and `1.8Gi` available. |
| Swap | `0B`. |
| SD root partition | `1023M` before expansion and `29.2G` after expansion. |
| Later root filesystem usage | `29G` total, `522M` used, and `27G` available. |

Linux mounts `/dev/mmcblk0p1` read/write.
The online filesystem expansion and package installation both complete.
These results show writes to the SD root.
The separate eMMC device, `/dev/mmcblk1`, is reported as read-only.

### Install packages and list devices

Run these commands in the board terminal as `fedora`:

```sh
sudo dnf install pciutils iputils usbutils -y
lsblk
lsusb
lspci
```

The capture shows successful installation of the diagnostic packages.
USB enumeration lists a Linux root hub, a Terminus 7-port hub, and a Realtek
802.11ac USB network device.
The PCI check reports `Cannot find any working access method.`
PCI enumeration is unavailable in this capture.

### Check Ethernet traffic

The captured Ethernet interface is `end0`.
Use `nmcli device status` to check the interface name on your board.
Replace `PUBLIC_IP` below with a reachable public IP address:

```sh
nmcli device status
nmcli -f CAPABILITIES.SPEED device show end0
ping -c 4 PUBLIC_IP
```

The capture shows a connected Ethernet interface at `100 Mb/s`.
All four ping requests receive replies, with `0%` packet loss.
It also shows a completed 100 MiB HTTP download in about nine seconds.

## 8. Check reboot over UART

Run this command in the board terminal:

```sh
sudo reboot
```

The capture shows filesystem synchronization, a read-only remount, and reset.
The board returns through FSBL to BOPOHA U-Boot and loads the kernel again.
The capture ends at that point. It does not contain a second OS login.

For later package updates and boot fallback, use the
[kernel update guide](https://github.com/BOPOHA/BPI-M4-COPR/blob/main/docs/KERNEL-UPDATES.md).
The [original-board upgrade guide]({{< relref "2026-12-01-bpi-m4-upgrade-original-board.md" >}})
also describes the Linux MTD method when you need to retain factory settings.
