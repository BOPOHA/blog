---
layout: post
title: "The Human Won: How I Argued an LLM Down to One Bash Script"
date: 2026-11-29
description: "An ARM board, GPT-6.1-sol, a Gemini review, and a stubborn human: why small experiments beat another layer of image-builder architecture."
tags: [ai, llm, linux, bash, fedora, embedded, debugging]
draft: false
---

The most convincing answer in this entire conversation was a shell prompt:

```text
[fedora@bpi-m4 ~]$
```

That was my SSH prompt on a Banana Pi M4, running Fedora from an image built
by one Bash script. My public key was already inside the image. Ethernet had
an address. The board had booted.

Getting there required kernel work, bootloader work, RPM packaging, and quite
a lot of conversation with an LLM. But the surprisingly difficult part was
persuading the assistant that the **image builder itself could be simple**.

I had to ask it to stop. I had to make the task smaller. I had to ask what
individual lines were doing. And I had to run experiments that contradicted
the explanation for why those lines were supposedly necessary.

I use AI coding tools because they help me get work done. This is a story
about one time the human had to keep control of what “done” meant.

## I wanted an image. The repository had other ambitions.

The hardware is the original Banana Pi M4: Realtek RTD1395, ARM64, 2 GiB of
RAM. My build laptop is Intel. The board runs a modern SPI loader that reads
an extlinux configuration and loads a kernel, DTB and initramfs from the SD
card.

There were three jobs, and I had already separated their repositories:

| Repository | Job |
| --- | --- |
| [BPI-M4-COPR](https://github.com/BOPOHA/BPI-M4-COPR) | Package the kernel and board tools; build natively on ARM64 in COPR |
| [BPI-M4-SPI](https://github.com/BOPOHA/BPI-M4-SPI) | Maintain the SPI bootloader |
| [BPI-M4-IMAGE](https://github.com/BOPOHA/BPI-M4-IMAGE) | Install those packages into an SD-card image |

The historical work stayed in
[BPI-M4-fc](https://github.com/BOPOHA/BPI-M4-fc).

That separation should have made IMAGE the boring repository. It did not
need to compile a kernel. It did not need to build U-Boot. It needed to put
an operating system and already-built board packages on a filesystem.

Instead, the workflow had accumulated an appliance, wrapper scripts, JSON
requests, package locks, generated manifests and checks around the inputs
and outputs. Some mechanisms addressed real concerns. Together they made a
small, board-specific task harder to understand than I wanted it to be.

I first questioned the Python scripts. The assistant helped replace them
with Bash and jq. That was progress, but I was still looking at too much
machinery. A Python program translated into several shell programs can
remain the same complicated design.

I was asking for a smaller job, not only a different language.

## I even asked another model to help me ask

I asked GPT-6.1-sol directly to simplify the builder. I also asked Gemini to
review the approach and produce a prompt for GPT-6.1-sol.

The resulting review described a single-script RPM image builder. It covered
loop devices, partitions, RPM bootstrap, cross-architecture scriptlets,
cleanup and the boundary between image assembly and compilation.

There were useful points in it. In particular, the Intel laptop still needed
a way to execute ARM64 package scriptlets: `--forcearch=aarch64` selects
packages, but does not make the CPU execute their binaries. QEMU binfmt
registration mattered.

But the review also said it had not been able to inspect the repositories.
That limitation mattered more than the polish of the proposed plan. Partition
selection, boot files and package names were facts in my checkout, not things
another model could establish by writing a confident specification.

Having a second model explain the idea did not end the argument. The useful
turn came when I stopped asking for an architecture review and asked for a
small experiment.

## “Stop.”

At one point I wrote:

> stop.

Then:

> it is not what i expect for.

My next request was deliberately plain. Make a 1 GiB file. Attach a loop
device. Create two partitions. Mount them and the filesystems needed for
chroot. Install a few Fedora core packages. Sync. Unmount.

I knew the basic RPM-rootfs approach from previous work. I did not need the
assistant to rediscover a general image-building platform. I needed a
proof of concept I could read and run.

We moved in small steps: the initial Bash proof of concept, ARM64 support,
and then the actual COPR board packages. First one small working thing,
then the next, then the next. These were incremental experiments in the
same workflow, rather than three new frameworks.

That changed the questions. Instead of “does this architecture cover all the
concerns?”, I could ask “what happened when I executed this operation?”

The answer came from my terminal.

## The workaround that survived only until I removed it

One build stopped at explicit RPM database initialization:

```text
error: can't create transaction lock on .../.rpm.lock (Permission denied)
```

We removed that separate initialization command and let DNF initialize the
target database during its first installation. The subsequent build passed
that point. We did not need to settle every detail of the helper's permission
failure to test the smaller path.

Another part of the script downloaded `bash`, `systemd-sysusers` and their
dependencies, then extracted the RPM payloads into the empty root filesystem
before doing a normal installation.

The explanation sounded reasonable: package scriptlets may need a shell or
sysusers inside the target before they can run. I asked why this particular
workflow needed the extraction. The assistant eventually acknowledged that
we had not established that the current DNF installation required it.

So I asked for the workaround to be removed, **without committing**, and
ran the script again. I wanted to see the actual error.

There was no error. The build finished.

That experiment established a narrow, useful fact: with our selected Fedora
packages, DNF version and ARM64 execution setup, the preliminary extraction
was unnecessary. It did not prove that every RPM bootstrap on every system
works the same way. It gave us enough evidence to delete our workaround.

This is where my old habit of rubber duck debugging helped. Explain the
line. Explain its consumer. Explain what fails without it. Then, when the
answer is still a hypothesis, test the hypothesis.

The model was the duck, the implementer and sometimes the source of the
hypothesis. I still had to ask the question.

## The board found a real missing dependency

The first image reached Fedora. Linux started all four CPUs, saw roughly
1.9 GiB of usable RAM in Server mode, mounted the SD root read/write and
started SSH.

Then the serial login failed:

```text
Timed out waiting for device dev-ttyS0.device - /dev/ttyS0.
Dependency failed for serial-getty@ttyS0.service.
```

The kernel was already printing to the serial port. But the minimal package
list was missing `systemd-udev`, which systemd needed for normal device
discovery. We added it and rebuilt.

The next boot found `ttyS0`, started the getty and gave me an automatic root
UART shell. NetworkManager also obtained an Ethernet DHCP address.

That addition earned its place. There was an observed failure, a specific
missing component and a successful test after adding it.

Simplicity did not mean insisting that dependencies are unnecessary. It meant
making their purpose visible.

## The empty partition and the confident wrong answer

We still had a 64 MiB FAT partition, inherited from the initial two-partition
experiment. It was mounted at `/mnt/boot-fat` during the build. Nothing was
copied into it.

The kernel bundles and extlinux configuration were under `/boot` on ext4.
I asked whether we needed the FAT partition at all.

Initially, the assistant said removing it would require changing the SPI
loader because the loader booted partition 2. The boot log did say
`mmc 0:2`, which made that explanation sound plausible.

But when we inspected the SPI source, it already looped over partitions,
looking for `/boot/extlinux/extlinux.conf`. It took the root PARTUUID and SD
write bounds from whichever partition contained that file.

The log described the partition it had found. It was not evidence of a
hard-coded partition number.

We removed FAT and built one ext4 partition, starting at 1 MiB. The board
booted again:

```text
mmcblk0     29.2G disk
└─mmcblk0p1 1023M part /
```

No SPI update was needed for that test. The card's remaining capacity stayed
unallocated; image generation and later filesystem expansion are separate
operations.

Reading a few lines of the actual source settled a question that several
paragraphs of explanation had made more confusing.

## A directory of files beat another configuration language

Once UART and Ethernet worked, I wanted my SSH key in the image. We already
had an environment variable for a public-key file, but I wanted a more
ordinary way to supply configuration.

The final layout uses two directories:

```text
system-config/
└── etc/
    ├── hostname
    ├── NetworkManager/system-connections/wired.nmconnection
    ├── systemd/system/serial-getty@ttyS0.service.d/autologin.conf
    └── yum.repos.d/
        ├── fedora.repo
        └── bpi-m4.repo

user-config/
└── home/fedora/.ssh/authorized_keys
```

The paths are the target paths. Personal files stay out of Git. Fedora's
release number uses DNF's existing `$releasever` substitution; ARM64 is a
constant for this board.

The order is important:

1. Copy repository definitions so DNF can install packages into the empty root.
2. Install packages and create the user account.
3. Copy the tracked system defaults.
4. Copy personal overrides last.
5. Apply target ownership and SSH permissions, then sync and unmount.

There is no later package transaction to overwrite the personal files. My
laptop's user ID does not become the owner of the target user's home.

That is enough structure to explain the behavior. It does not need another
schema describing where `/home/fedora/.ssh/authorized_keys` should go.

After rebuilding and flashing, I connected with my embedded public key. SSH
noticed the new OS had generated a new host key. Once I updated the saved
host entry, the connection reached the prompt at the start of this post.

## What survived the argument

The image assembler ended at **113 lines of Bash**, plus small configuration
files and operating instructions. The
[replacement commit, 728e014](https://github.com/BOPOHA/BPI-M4-IMAGE/commit/728e014928cab4dbd623e909fa4592484bd78c0c),
includes the complete diff and my account of the debugging process in its commit
message. It removes more than 5,000 lines from the previous workflow, mostly locks, manifests, helper code
and old documentation. That deletion count measures repository reduction;
it is not a benchmark of how good either design was.

The operator still runs privileged commands manually. The script refuses to
overwrite an existing image and cleans up its mounts and loop device. ARM64
scriptlets still need QEMU on my Intel host. DNF still resolves dependencies
and runs package scriptlets.

I also chose to remove the builder's package signature and hash audits for
this workflow. The current build disables package signature checks. That is
my explicit choice for this experiment, not a consequence of Bash or proof
that trusted download URLs make verification redundant.

The observed result on November 29, 2026 was specific: Fedora 45, kernel
`7.3.5-bpi_m4_fc_p10.r7.ad26b33b92c4`, one ext4 SD partition, root UART
login, Ethernet DHCP and SSH public-key login on the original 2 GiB board.
It did not establish HDMI playback, Media firmware behavior or eMMC boot.
Those are different tests.

## The human won by making the claim testable

There is a satisfying version of this story in which I outsmarted two models
and Bash defeated AI. It would leave out the assistant's useful work. The
LLM implemented the successive experiments, helped diagnose the missing
udev package, read the SPI partition-selection code and organized the final
copy order.

What I supplied was the constraint it kept drifting away from: **build the
smallest version that answers the next real question**.

Another model's review could sharpen that question. A better prompt could
express it more clearly. Neither could replace the decision to remove a
supposedly necessary workaround and run the result on the actual machine.

The practical win was getting from explanations to observations. I asked
for a small script. I checked its lines. I ran it. I flashed the image myself.
I watched the UART. When something failed, we added what that failure called
for. When something worked without a component, we deleted the component.

The board did not care how persuasive the architecture review sounded.
It gave me a shell.
