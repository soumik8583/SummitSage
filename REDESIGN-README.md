# Summit Sage — integrated redesign

Full source tree based on the supplied premium-redesign branch. No deployment has been performed.

## Preview
Use a separate Vercel preview deployment of premium-redesign, not production. Upload the contents of this archive to that branch, preserving paths. Alternatively run `npm ci` and `npm start` locally with the original environment configuration. Never commit secrets. Use a separate test database for write tests; do not test payments against production.

## Changes
Shared typography, colours and responsive styling across existing pages; rebuilt homepage, about, gallery, community and journal; corrected founders and founding date; removed several demo datasets; added contact fields and corresponding API detail storage. Existing API, payment, database and admin routes retained.

## Remaining verification
Original monk logo image and authentic trek/gallery photos were not supplied in this ZIP; existing logo remains. Generic mountain imagery is illustrative. Actual WhatsApp group invite not supplied; buttons request an invitation through the existing business number. Existing catalogue is database-managed; no live data was accessed or changed. Existing booking, ratings, availability, prices, payment and admin flows need live staging verification; some legacy demo copy may remain in secondary pages. New event management, expanded filters and analytics are not implemented by this visual redesign. Verify Decathlon wording and image rights before publishing.
