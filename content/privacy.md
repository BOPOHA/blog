---
title: "Privacy and analytics"
date: 2026-12-12
description: "How this blog uses optional analytics and saves your choice."
draft: false
---

This blog uses Google Analytics to measure visits and site use.
The Google tag loads only after you allow analytics or the regional policy
permits analytics without a prompt. Advertising consent stays denied.
Google signals, advertising personalization, and user-provided data are disabled.

Use **Privacy settings** in the footer to allow or reject analytics.
You can read all posts without analytics. Your explicit choice overrides the
regional default. Global Privacy Control disables analytics everywhere,
even after an earlier acceptance.

## Regional default

CloudFront uses the connection country and, for US connections, the state
to return a policy from `/privacy-region`. The endpoint returns only the policy
and version. It does not return your IP address, country, or state.
IP location can differ from where you live, especially with a VPN or proxy.
A failed lookup or unknown location requires acceptance before analytics loads.

The shared precautionary policy was reviewed on November 14, 2026.
It requires acceptance in these 126 countries and jurisdictions, by code:

AD, AL, AM, AO, AR, AT, AZ, BA, BB, BE, BF, BG, BH, BJ, BN, BR, BS, BW, BY, BZ, CA, CD, CG, CH, CI, CN, CO, CR, CU, CV, CY, CZ, DE, DK, DO, DZ, EC, EE, EG, ES, ET, FI, FR, GA, GB, GE, GH, GN, GQ, GR, HR, HU, ID, IE, IL, IS, IT, JM, JO, KE, KG, KR, KZ, LB, LC, LI, LT, LU, LV, MA, MC, MD, ME, MK, ML, MN, MO, MR, MT, MU, MW, MY, NE, NG, NL, NO, NP, OM, PA, PE, PH, PL, PT, QA, RO, RS, RU, RW, SA, SC, SE, SI, SK, SM, SN, SO, ST, SV, SZ, TD, TG, TH, TJ, TM, TN, TR, TW, TZ, UA, UG, UY, UZ, VN, ZA, ZM, ZW.

It also requires acceptance in these 20 US states, by code:

CA, CO, CT, DE, FL, IA, IN, KY, MD, MN, MT, NE, NH, NJ, OR, RI, TN, TX, UT, VA.

Other known regions permit analytics without a prompt. Missing or unknown US
state data requires acceptance. This list is a site policy, not a claim that
every listed country or state requires the same analytics consent rule.

## Saved choices and cookies

Your browser stores your choice in local storage under
`blog-vorona-me-analytics-consent-v1`. New choices expire after 180 days.
Automatic regional permission is not stored as your acceptance.
If browser storage is blocked, your choice can apply only to the current page.
Analytics stays off until you choose to allow it in that case.

Google Analytics can set cookies such as `_ga` after analytics is enabled.
If you reject analytics after it has loaded, the controller removes accessible
analytics cookies and reloads the page to stop the loaded tag.

## Hosting and external content

AWS S3 and CloudFront serve the blog. Hosting services receive connection data
to deliver pages. Google receives requests when analytics is enabled.
Images, links, and embedded content from other sites can make separate requests.
The analytics control does not control those services.

See [Google's privacy policy](https://policies.google.com/privacy) and
[AWS's privacy notice](https://aws.amazon.com/privacy/).
For questions, contact the author through the GitHub link in the site menu.
