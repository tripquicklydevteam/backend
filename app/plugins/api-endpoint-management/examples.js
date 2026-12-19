/**
 * API Endpoint Management — response examples, captured from a running server with the demo data
 * (Settings → Demo data, npm run demo:import) and cleaned: keys and tokens shortened, one item per list, long text cut.
 * "id#group" (e.g. hotels.search#homestay-villa, content.find#group-packages) = the same endpoint as used in that group (groups.js).
 * registry.js uses them as the documented `response` of each endpoint (docs, Postman, OpenAPI and the
 * response-field trees of the admin). Ids ending in #preview are the answer without { "confirm": true }.
 * The values are dummy data; the keys and the shape are what the server answers.
 */
export const EXAMPLES = {
  "customer.config": {
    "data": {
      "loginMethods": [
        "password",
        "otp"
      ],
      "otpRequired": true,
      "loginOtpRequired": true,
      "codeLength": 6,
      "codeExpiresIn": 300,
      "resendIn": 60,
      "passwordReset": true,
      "accessTokenExpiresIn": 900,
      "refreshTokenDays": 30,
      "passwordRules": [
        "At least 10 characters",
        "An uppercase letter (A–Z)",
        "A lowercase letter (a–z)",
        "A number (0–9)",
        "Not the same as your email address"
      ],
      "phone": {
        "defaultCountry": "+91",
        "accepts": "10-digit Indian mobile numbers, or + and the country code"
      }
    }
  },
  "customer.register": {
    "data": {
      "otpRequired": true,
      "purpose": "register",
      "phone": "+9198•••••914",
      "codeLength": 6,
      "expiresIn": 300,
      "resendIn": 60,
      "message": "We sent a code by SMS to verify your number."
    }
  },
  "customer.register.verify": {
    "data": {
      "tokenType": "Bearer",
      "accessToken": "eyJhbGciOiJIUzI1NiIs…",
      "expiresIn": 900,
      "refreshToken": "rt_…",
      "refreshExpiresAt": "2027-01-15T14:59:19.201Z",
      "customer": {
        "id": 7,
        "phone": "+91 98765 43210",
        "firstName": "",
        "lastName": "",
        "email": null,
        "status": "active",
        "phoneVerified": true,
        "hasPassword": false,
        "linkedToStore": true,
        "createdAt": "2026-12-16T14:59:19.000Z"
      }
    }
  },
  "customer.me": {
    "data": {
      "id": 7,
      "phone": "+91 98765 43210",
      "firstName": "",
      "lastName": "",
      "email": null,
      "status": "active",
      "phoneVerified": true,
      "hasPassword": false,
      "linkedToStore": true,
      "createdAt": "2026-12-16T14:59:19.000Z"
    }
  },
  "customer.me.update": {
    "data": {
      "id": 7,
      "phone": "+91 98765 43210",
      "firstName": "Ravi",
      "lastName": "Kumar",
      "email": "ravi@example.com",
      "status": "active",
      "phoneVerified": true,
      "hasPassword": false,
      "linkedToStore": true,
      "createdAt": "2026-12-16T14:59:19.000Z"
    }
  },
  "customer.me.password": {
    "data": {
      "tokenType": "Bearer",
      "accessToken": "eyJhbGciOiJIUzI1NiIs…",
      "expiresIn": 900,
      "refreshToken": "rt_…",
      "refreshExpiresAt": "2027-01-15T14:59:20.155Z",
      "customer": {
        "id": 7,
        "phone": "+91 98765 43210",
        "firstName": "Ravi",
        "lastName": "Kumar",
        "email": "ravi@example.com",
        "status": "active",
        "phoneVerified": true,
        "hasPassword": true,
        "linkedToStore": true,
        "createdAt": "2026-12-16T14:59:19.000Z"
      },
      "message": "Password changed. You were signed out on every other device."
    }
  },
  "customer.login": {
    "data": {
      "tokenType": "Bearer",
      "accessToken": "eyJhbGciOiJIUzI1NiIs…",
      "expiresIn": 900,
      "refreshToken": "rt_…",
      "refreshExpiresAt": "2027-01-15T14:59:20.960Z",
      "customer": {
        "id": 7,
        "phone": "+91 98765 43210",
        "firstName": "Ravi",
        "lastName": "Kumar",
        "email": "ravi@example.com",
        "status": "active",
        "phoneVerified": true,
        "hasPassword": true,
        "linkedToStore": true,
        "createdAt": "2026-12-16T14:59:19.000Z"
      }
    }
  },
  "customer.token.refresh": {
    "data": {
      "tokenType": "Bearer",
      "accessToken": "eyJhbGciOiJIUzI1NiIs…",
      "expiresIn": 900,
      "refreshToken": "rt_…",
      "refreshExpiresAt": "2027-01-15T14:59:20.979Z",
      "customer": {
        "id": 7,
        "phone": "+91 98765 43210",
        "firstName": "Ravi",
        "lastName": "Kumar",
        "email": "ravi@example.com",
        "status": "active",
        "phoneVerified": true,
        "hasPassword": true,
        "linkedToStore": true,
        "createdAt": "2026-12-16T14:59:19.000Z"
      }
    }
  },
  "customer.password.forgot": {
    "data": {
      "otpRequired": true,
      "purpose": "reset",
      "phone": "+9198•••••914",
      "codeLength": 6,
      "expiresIn": 300,
      "resendIn": 60,
      "message": "If this number has an account, we sent a code by SMS."
    }
  },
  "customer.otp.resend": {
    "data": {
      "otpRequired": true,
      "purpose": "reset",
      "phone": "+9198•••••914",
      "codeLength": 6,
      "expiresIn": 300,
      "resendIn": 60,
      "message": "We sent a new code by SMS."
    }
  },
  "customer.password.reset": {
    "data": {
      "ok": true,
      "message": "Your password was changed and every device was signed out. Please sign in."
    }
  },
  "customer.login.otp": {
    "data": {
      "otpRequired": true,
      "purpose": "login",
      "phone": "+9198•••••914",
      "codeLength": 6,
      "expiresIn": 300,
      "resendIn": 60,
      "message": "If this number has an account, we sent a code by SMS to sign you in."
    }
  },
  "customer.login.verify": {
    "data": {
      "tokenType": "Bearer",
      "accessToken": "eyJhbGciOiJIUzI1NiIs…",
      "expiresIn": 900,
      "refreshToken": "rt_…",
      "refreshExpiresAt": "2027-01-15T14:59:21.885Z",
      "customer": {
        "id": 7,
        "phone": "+91 98765 43210",
        "firstName": "Ravi",
        "lastName": "Kumar",
        "email": "ravi@example.com",
        "status": "active",
        "phoneVerified": true,
        "hasPassword": true,
        "linkedToStore": true,
        "createdAt": "2026-12-16T14:59:19.000Z"
      }
    }
  },
  "customer.me.phone": {
    "data": {
      "otpRequired": true,
      "purpose": "phone",
      "phone": "+9197•••••894",
      "codeLength": 6,
      "expiresIn": 300,
      "resendIn": 60,
      "message": "We sent a code by SMS to your new number."
    }
  },
  "customer.me.phone.verify": {
    "data": {
      "id": 7,
      "phone": "+91 98765 43210",
      "firstName": "Ravi",
      "lastName": "Kumar",
      "email": "ravi@example.com",
      "status": "active",
      "phoneVerified": true,
      "hasPassword": true,
      "linkedToStore": true,
      "createdAt": "2026-12-16T14:59:19.000Z"
    }
  },
  "customer.password.link.check": {
    "data": {
      "valid": true,
      "purpose": "reset",
      "phone": "+9197•••••894",
      "firstName": "Ravi",
      "expiresAt": "2026-12-17T14:59:22.000Z"
    }
  },
  "customer.password.link": {
    "data": {
      "ok": true,
      "phone": "+9197•••••894",
      "message": "Your password is saved. Sign in with your mobile number and the new password."
    }
  },
  "store.info": {
    "data": {
      "name": "Trip Quickly",
      "currency": "INR",
      "pricesIncludeTax": true,
      "taxLabel": "GST",
      "taxes": {
        "group-package": {
          "enabled": true,
          "pricesIncludeTax": true,
          "rate": 5,
          "slabs": null
        },
        "personal-package": {
          "enabled": true,
          "pricesIncludeTax": true,
          "rate": 5,
          "slabs": null
        },
        "hotel": {
          "enabled": true,
          "pricesIncludeTax": false,
          "rate": null,
          "slabs": [
            {
              "upTo": 1000,
              "rate": 0
            }
          ]
        },
        "homestay-villa": {
          "enabled": true,
          "pricesIncludeTax": false,
          "rate": null,
          "slabs": [
            {
              "upTo": 1000,
              "rate": 0
            }
          ]
        }
      },
      "packageTypes": [
        "group-package",
        "personal-package"
      ],
      "paymentMethods": [
        {
          "id": "razorpay",
          "title": "Razorpay"
        }
      ],
      "couponsEnabled": true,
      "requireTravellerNames": false,
      "termsUrl": null,
      "endpoints": [
        "GET /packages",
        "GET /packages/:type/:idOrSlug",
        "GET /packages/by-slug/:slug",
        "GET /offers",
        "POST /cart"
      ]
    }
  },
  "store.packages.meta": {
    "data": {
      "type": "group-package",
      "types": [
        "group-package",
        "personal-package"
      ],
      "categories": [
        {
          "id": 2,
          "name": "Trekking",
          "slug": "trekking",
          "parentId": 1,
          "level": 2,
          "path": "Adventure › Trekking",
          "sortOrder": 0,
          "depth": 1,
          "packages": 1
        }
      ],
      "destinations": [
        {
          "id": 1,
          "name": "India",
          "slug": "india",
          "parentId": null,
          "level": "Country",
          "path": "India",
          "region": "National",
          "code": "IN",
          "depth": 0,
          "packages": 5
        }
      ],
      "filters": {
        "price": {
          "min": 16650,
          "max": 45000
        },
        "days": {
          "min": 6,
          "max": 10
        },
        "nights": {
          "min": 5,
          "max": 9
        },
        "hotelRating": [
          "1 Star",
          "2 Star",
          "3 Star",
          "4 Star",
          "5 Star"
        ],
        "trainIncluded": [
          true,
          false
        ],
        "flightIncluded": [
          true,
          false
        ],
        "onSale": 2,
        "sort": [
          "featured",
          "price:asc",
          "price:desc",
          "duration:asc",
          "duration:desc"
        ]
      }
    }
  },
  "store.offers": {
    "data": [
      {
        "id": 2,
        "kind": "offer",
        "name": "Weekend flash sale (demo)",
        "badge": "Flash sale",
        "packages": null,
        "packageTypes": [
          "group-package",
          "personal-package"
        ],
        "status": "live",
        "saleFrom": "2026-12-12",
        "saleTo": "2026-12-18",
        "travelFrom": null,
        "travelTo": null,
        "minPersons": 2,
        "slots": [
          {
            "from": "00:00",
            "to": "23:59",
            "mode": "percent_off",
            "value": 10,
            "label": "All day",
            "personsLeft": null,
            "liveNow": true
          }
        ]
      }
    ],
    "meta": {
      "now": "2026-12-16T14:59:24.947Z",
      "timezone": "Asia/Kolkata"
    }
  },
  "store.packages": {
    "data": [
      {
        "type": "group-package",
        "id": 1,
        "name": "Kashmir Great Lakes Trek",
        "currency": "INR",
        "packageType": "Group Package",
        "rating": {
          "average": 5,
          "count": 1
        },
        "bookingStyle": "fixed-dates",
        "travelDate": {
          "required": true,
          "choose": "fixed-date",
          "dates": [
            "2027-02-20"
          ],
          "closesDaysBefore": 60
        },
        "price": 16650,
        "priceHtml": "₹16,650.00",
        "regularPrice": 18500,
        "salePrice": 16650,
        "priceSplit": {
          "price": 15857.14,
          "tax": 792.86,
          "total": 16650,
          "taxRate": 5
        },
        "regularPriceSplit": {
          "price": 17619.05,
          "tax": 880.95,
          "total": 18500,
          "taxRate": 5
        },
        "pricesIncludeTax": true,
        "taxRate": 5,
        "onSale": true,
        "activeSale": {
          "price": 16650,
          "startDate": "2026-12-12",
          "endDate": "2026-12-18",
          "travelDate": "2027-02-20",
          "bookableOnline": true
        },
        "sales": [
          {
            "price": 16650,
            "startDate": "2026-12-12",
            "endDate": "2026-12-18",
            "status": "running",
            "offer": "Weekend flash sale (demo)",
            "travelDates": [
              "2027-02-20"
            ]
          }
        ],
        "percentageOfSales": 10,
        "salesPriceSplit": {
          "price": 15857.14,
          "tax": 792.86,
          "total": 16650,
          "taxRate": 5
        },
        "fixedDates": [
          {
            "date": "2027-01-09",
            "bookable": false,
            "price": 15210,
            "priceSplit": {
              "price": 14485.71,
              "tax": 724.29,
              "total": 15210,
              "taxRate": 5
            },
            "regularPrice": 18500,
            "onSale": true,
            "activeSale": {
              "price": 16900,
              "startDate": "2026-12-09",
              "endDate": "2026-12-24",
              "status": "running"
            },
            "sales": [
              {
                "price": 16900,
                "startDate": "2026-12-09",
                "endDate": "2026-12-24",
                "status": "running"
              }
            ],
            "percentageOfSales": 17.78,
            "salesPriceSplit": {
              "price": 14485.71,
              "tax": 724.29,
              "total": 15210,
              "taxRate": 5
            },
            "persons": {
              "min": 1,
              "max": 12
            },
            "seats": 20,
            "seatsLeft": 20,
            "soldOut": false,
            "bookingClosed": true,
            "festival": null,
            "offer": {
              "id": 2,
              "name": "Weekend flash sale (demo)",
              "badge": "Flash sale",
              "key": "2:0",
              "endsAt": "2026-12-16T23:59",
              "minPersons": 2,
              "maxPersons": null
            }
          }
        ],
        "persons": {
          "min": 1,
          "max": 12,
          "seatsPerTravelDate": null
        },
        "festival": null,
        "offer": {
          "id": 2,
          "name": "Weekend flash sale (demo)",
          "badge": "Flash sale",
          "key": "2:0",
          "endsAt": "2026-12-16T23:59",
          "minPersons": 2,
          "maxPersons": null
        },
        "fromDate": "2027-02-20",
        "beforeOffer": 18500,
        "purchasable": true,
        "variants": [],
        "entry": {
          "id": 1,
          "title": "Kashmir Great Lakes Trek",
          "slug": "kashmir-great-lakes-trek",
          "destinations": [
            {
              "id": 4,
              "name": "Srinagar",
              "slug": "srinagar",
              "level": "Place",
              "code": null,
              "region": "National",
              "full_path": "India › North India › Jammu & Kashmir › Srinagar",
              "short_description": "Srinagar — tours, hotels and travel tips.",
              "description": "<p>Discover Srinagar with Trip Quickly.</p>",
              "status": "published",
              "publishedAt": "2026-12-12T13:17:37.000Z",
              "isFeatured": false,
              "createdAt": "2026-12-12T13:17:37.000Z",
              "updatedAt": "2026-12-12T13:17:37.000Z"
            }
          ],
          "categories": [
            {
              "id": 3,
              "name": "Himalayan Treks",
              "slug": "himalayan-treks",
              "level": 3,
              "full_path": "Adventure › Trekking › Himalayan Treks",
              "sort_order": 0,
              "short_description": "Himalayan Treks packages.",
              "description": null,
              "status": "published",
              "publishedAt": "2026-12-12T13:17:38.000Z",
              "isFeatured": false,
              "createdAt": "2026-12-12T13:17:38.000Z",
              "updatedAt": "2026-12-12T13:17:38.000Z"
            }
          ],
          "duration_days": 7,
          "duration_nights": 6,
          "hotel_category_rating": "3 Star",
          "train_ticket_included": false,
          "flight_ticket_included": false,
          "excerpt": "Seven alpine lakes, flower meadows and the best campsites of the Himalaya — with experienced trek leaders.",
          "description": "<p>Seven alpine lakes, flower meadows and the best campsites of the Himalaya — with experienced trek leaders.</p>",
          "featured_image": {
            "id": 4,
            "name": "kashmir.jpg",
            "alternativeText": "Kashmir Valley (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 37348,
            "url": "/uploads/dummy/dummy-kashmir-6a78d2.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:31.000Z",
            "updatedAt": "2026-12-12T13:17:31.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-kashmir-6a78d2.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                "width": 245,
                "height": 156,
                "size": 2056,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                "width": 500,
                "height": 313,
                "size": 4408,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                "width": 750,
                "height": 469,
                "size": 7062,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                "width": 1000,
                "height": 625,
                "size": 10090,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp 500w,…",
            "focalPoint": null
          },
          "gallery": [
            {
              "id": 4,
              "name": "kashmir.jpg",
              "alternativeText": "Kashmir Valley (demo image)",
              "caption": null,
              "width": 1600,
              "height": 1000,
              "mime": "image/jpeg",
              "ext": ".jpg",
              "size": 37348,
              "url": "/uploads/dummy/dummy-kashmir-6a78d2.jpg",
              "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
              "folderId": null,
              "kind": "image",
              "createdAt": "2026-12-12T13:17:31.000Z",
              "updatedAt": "2026-12-12T13:17:31.000Z",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-kashmir-6a78d2.jpg",
              "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
              "formats": {
                "thumbnail": {
                  "url": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                  "width": 245,
                  "height": 156,
                  "size": 2056,
                  "mime": "image/webp",
                  "label": "Thumbnail"
                },
                "small": {
                  "url": "/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                  "width": 500,
                  "height": 313,
                  "size": 4408,
                  "mime": "image/webp",
                  "label": "Small"
                },
                "medium": {
                  "url": "/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                  "width": 750,
                  "height": 469,
                  "size": 7062,
                  "mime": "image/webp",
                  "label": "Medium"
                },
                "large": {
                  "url": "/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                  "width": 1000,
                  "height": 625,
                  "size": 10090,
                  "mime": "image/webp",
                  "label": "Large"
                }
              },
              "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp 500w,…",
              "focalPoint": null
            }
          ],
          "inclusions": null,
          "itinerary": [
            {
              "day": 1,
              "title": "Arrive in Srinagar",
              "description": "<p>Airport pick-up, shikara ride on Dal Lake and a night on a houseboat.</p>",
              "meals": "Full board",
              "photos": [
                {
                  "id": 4,
                  "name": "kashmir.jpg",
                  "alternativeText": "Kashmir Valley (demo image)",
                  "caption": null,
                  "width": 1600,
                  "height": 1000,
                  "mime": "image/jpeg",
                  "ext": ".jpg",
                  "size": 37348,
                  "url": "/uploads/dummy/dummy-kashmir-6a78d2.jpg",
                  "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                  "folderId": null,
                  "kind": "image",
                  "createdAt": "2026-12-12T13:17:31.000Z",
                  "updatedAt": "2026-12-12T13:17:31.000Z",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-kashmir-6a78d2.jpg",
                  "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                  "formats": {
                    "thumbnail": {
                      "url": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                      "width": 245,
                      "height": 156,
                      "size": 2056,
                      "mime": "image/webp",
                      "label": "Thumbnail"
                    },
                    "small": {
                      "url": "/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                      "width": 500,
                      "height": 313,
                      "size": 4408,
                      "mime": "image/webp",
                      "label": "Small"
                    },
                    "medium": {
                      "url": "/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                      "width": 750,
                      "height": 469,
                      "size": 7062,
                      "mime": "image/webp",
                      "label": "Medium"
                    },
                    "large": {
                      "url": "/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                      "width": 1000,
                      "height": 625,
                      "size": 10090,
                      "mime": "image/webp",
                      "label": "Large"
                    }
                  },
                  "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp 500w,…",
                  "focalPoint": null
                }
              ],
              "inclusions": null,
              "exclusions": null,
              "sightseeing": null,
              "activity": null
            }
          ],
          "seo": {
            "meta_title": "Kashmir Great Lakes Trek | Trip Quickly",
            "meta_description": "Seven alpine lakes, flower meadows and the best campsites of the Himalaya — with experienced trek leaders.",
            "keywords": null,
            "canonical_url": null,
            "og_image": {
              "id": 4,
              "name": "kashmir.jpg",
              "alternativeText": "Kashmir Valley (demo image)",
              "caption": null,
              "width": 1600,
              "height": 1000,
              "mime": "image/jpeg",
              "ext": ".jpg",
              "size": 37348,
              "url": "/uploads/dummy/dummy-kashmir-6a78d2.jpg",
              "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
              "folderId": null,
              "kind": "image",
              "createdAt": "2026-12-12T13:17:31.000Z",
              "updatedAt": "2026-12-12T13:17:31.000Z",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-kashmir-6a78d2.jpg",
              "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
              "formats": {
                "thumbnail": {
                  "url": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                  "width": 245,
                  "height": 156,
                  "size": 2056,
                  "mime": "image/webp",
                  "label": "Thumbnail"
                },
                "small": {
                  "url": "/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                  "width": 500,
                  "height": 313,
                  "size": 4408,
                  "mime": "image/webp",
                  "label": "Small"
                },
                "medium": {
                  "url": "/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                  "width": 750,
                  "height": 469,
                  "size": 7062,
                  "mime": "image/webp",
                  "label": "Medium"
                },
                "large": {
                  "url": "/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                  "width": 1000,
                  "height": 625,
                  "size": 10090,
                  "mime": "image/webp",
                  "label": "Large"
                }
              },
              "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp 500w,…",
              "focalPoint": null
            },
            "no_index": false
          },
          "package_data": {
            "enabled": true,
            "trip_scope": "National",
            "regular_price": 18500,
            "min_persons": 1,
            "max_persons": 12,
            "overbook_seats": null,
            "variants": [],
            "travel_dates": [
              {
                "date": "2027-01-09",
                "seats": 20,
                "min_persons": null,
                "max_persons": null,
                "sales": [
                  {
                    "price": 16900,
                    "start_date": "2026-12-09",
                    "end_date": "2026-12-24"
                  }
                ]
              }
            ]
          },
          "author": {
            "id": 3,
            "firstname": "Diya",
            "lastname": "Kapoor",
            "username": null
          },
          "status": "published",
          "publishedAt": "2026-12-14T18:45:22.000Z",
          "scheduledAt": null,
          "isFeatured": true,
          "createdAt": "2026-12-12T13:17:41.000Z",
          "updatedAt": "2026-12-14T18:45:22.000Z"
        }
      }
    ],
    "meta": {
      "types": [
        "group-package",
        "personal-package"
      ],
      "type": "group-package",
      "filters": {
        "sort": "price:asc"
      },
      "pagination": {
        "page": 1,
        "pageSize": 50,
        "pageCount": 1,
        "total": 6
      }
    }
  },
  "store.package": {
    "data": {
      "type": "group-package",
      "id": 1,
      "name": "Kashmir Great Lakes Trek",
      "currency": "INR",
      "packageType": "Group Package",
      "rating": {
        "average": 5,
        "count": 1
      },
      "bookingStyle": "fixed-dates",
      "travelDate": {
        "required": true,
        "choose": "fixed-date",
        "dates": [
          "2027-02-20"
        ],
        "closesDaysBefore": 60
      },
      "price": 16650,
      "priceHtml": "₹16,650.00",
      "regularPrice": 18500,
      "salePrice": 16650,
      "priceSplit": {
        "price": 15857.14,
        "tax": 792.86,
        "total": 16650,
        "taxRate": 5
      },
      "regularPriceSplit": {
        "price": 17619.05,
        "tax": 880.95,
        "total": 18500,
        "taxRate": 5
      },
      "pricesIncludeTax": true,
      "taxRate": 5,
      "onSale": true,
      "activeSale": {
        "price": 16650,
        "startDate": "2026-12-12",
        "endDate": "2026-12-18",
        "travelDate": "2027-02-20",
        "bookableOnline": true
      },
      "sales": [
        {
          "price": 16650,
          "startDate": "2026-12-12",
          "endDate": "2026-12-18",
          "status": "running",
          "offer": "Weekend flash sale (demo)",
          "travelDates": [
            "2027-02-20"
          ]
        }
      ],
      "percentageOfSales": 10,
      "salesPriceSplit": {
        "price": 15857.14,
        "tax": 792.86,
        "total": 16650,
        "taxRate": 5
      },
      "fixedDates": [
        {
          "date": "2027-01-09",
          "bookable": false,
          "price": 15210,
          "priceSplit": {
            "price": 14485.71,
            "tax": 724.29,
            "total": 15210,
            "taxRate": 5
          },
          "regularPrice": 18500,
          "onSale": true,
          "activeSale": {
            "price": 16900,
            "startDate": "2026-12-09",
            "endDate": "2026-12-24",
            "status": "running"
          },
          "sales": [
            {
              "price": 16900,
              "startDate": "2026-12-09",
              "endDate": "2026-12-24",
              "status": "running"
            }
          ],
          "percentageOfSales": 17.78,
          "salesPriceSplit": {
            "price": 14485.71,
            "tax": 724.29,
            "total": 15210,
            "taxRate": 5
          },
          "persons": {
            "min": 1,
            "max": 12
          },
          "seats": 20,
          "seatsLeft": 20,
          "soldOut": false,
          "bookingClosed": true,
          "festival": null,
          "offer": {
            "id": 2,
            "name": "Weekend flash sale (demo)",
            "badge": "Flash sale",
            "key": "2:0",
            "endsAt": "2026-12-16T23:59",
            "minPersons": 2,
            "maxPersons": null
          }
        }
      ],
      "persons": {
        "min": 1,
        "max": 12,
        "seatsPerTravelDate": null
      },
      "festival": null,
      "offer": {
        "id": 2,
        "name": "Weekend flash sale (demo)",
        "badge": "Flash sale",
        "key": "2:0",
        "endsAt": "2026-12-16T23:59",
        "minPersons": 2,
        "maxPersons": null
      },
      "fromDate": "2027-02-20",
      "beforeOffer": 18500,
      "purchasable": true,
      "variants": [],
      "entry": {
        "id": 1,
        "title": "Kashmir Great Lakes Trek",
        "slug": "kashmir-great-lakes-trek",
        "destinations": [
          {
            "id": 4,
            "name": "Srinagar",
            "slug": "srinagar",
            "level": "Place",
            "code": null,
            "region": "National",
            "full_path": "India › North India › Jammu & Kashmir › Srinagar",
            "short_description": "Srinagar — tours, hotels and travel tips.",
            "description": "<p>Discover Srinagar with Trip Quickly.</p>",
            "status": "published",
            "publishedAt": "2026-12-12T13:17:37.000Z",
            "isFeatured": false,
            "createdAt": "2026-12-12T13:17:37.000Z",
            "updatedAt": "2026-12-12T13:17:37.000Z"
          }
        ],
        "categories": [
          {
            "id": 3,
            "name": "Himalayan Treks",
            "slug": "himalayan-treks",
            "level": 3,
            "full_path": "Adventure › Trekking › Himalayan Treks",
            "sort_order": 0,
            "short_description": "Himalayan Treks packages.",
            "description": null,
            "status": "published",
            "publishedAt": "2026-12-12T13:17:38.000Z",
            "isFeatured": false,
            "createdAt": "2026-12-12T13:17:38.000Z",
            "updatedAt": "2026-12-12T13:17:38.000Z"
          }
        ],
        "duration_days": 7,
        "duration_nights": 6,
        "hotel_category_rating": "3 Star",
        "train_ticket_included": false,
        "flight_ticket_included": false,
        "excerpt": "Seven alpine lakes, flower meadows and the best campsites of the Himalaya — with experienced trek leaders.",
        "description": "<p>Seven alpine lakes, flower meadows and the best campsites of the Himalaya — with experienced trek leaders.</p>",
        "featured_image": {
          "id": 4,
          "name": "kashmir.jpg",
          "alternativeText": "Kashmir Valley (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 37348,
          "url": "/uploads/dummy/dummy-kashmir-6a78d2.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:31.000Z",
          "updatedAt": "2026-12-12T13:17:31.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-kashmir-6a78d2.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
              "width": 245,
              "height": 156,
              "size": 2056,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
              "width": 500,
              "height": 313,
              "size": 4408,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
              "width": 750,
              "height": 469,
              "size": 7062,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
              "width": 1000,
              "height": 625,
              "size": 10090,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp 500w,…",
          "focalPoint": null
        },
        "gallery": [
          {
            "id": 4,
            "name": "kashmir.jpg",
            "alternativeText": "Kashmir Valley (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 37348,
            "url": "/uploads/dummy/dummy-kashmir-6a78d2.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:31.000Z",
            "updatedAt": "2026-12-12T13:17:31.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-kashmir-6a78d2.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                "width": 245,
                "height": 156,
                "size": 2056,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                "width": 500,
                "height": 313,
                "size": 4408,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                "width": 750,
                "height": 469,
                "size": 7062,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                "width": 1000,
                "height": 625,
                "size": 10090,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp 500w,…",
            "focalPoint": null
          }
        ],
        "inclusions": null,
        "itinerary": [
          {
            "day": 1,
            "title": "Arrive in Srinagar",
            "description": "<p>Airport pick-up, shikara ride on Dal Lake and a night on a houseboat.</p>",
            "meals": "Full board",
            "photos": [
              {
                "id": 4,
                "name": "kashmir.jpg",
                "alternativeText": "Kashmir Valley (demo image)",
                "caption": null,
                "width": 1600,
                "height": 1000,
                "mime": "image/jpeg",
                "ext": ".jpg",
                "size": 37348,
                "url": "/uploads/dummy/dummy-kashmir-6a78d2.jpg",
                "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                "folderId": null,
                "kind": "image",
                "createdAt": "2026-12-12T13:17:31.000Z",
                "updatedAt": "2026-12-12T13:17:31.000Z",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-kashmir-6a78d2.jpg",
                "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                "formats": {
                  "thumbnail": {
                    "url": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                    "width": 245,
                    "height": 156,
                    "size": 2056,
                    "mime": "image/webp",
                    "label": "Thumbnail"
                  },
                  "small": {
                    "url": "/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                    "width": 500,
                    "height": 313,
                    "size": 4408,
                    "mime": "image/webp",
                    "label": "Small"
                  },
                  "medium": {
                    "url": "/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                    "width": 750,
                    "height": 469,
                    "size": 7062,
                    "mime": "image/webp",
                    "label": "Medium"
                  },
                  "large": {
                    "url": "/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                    "width": 1000,
                    "height": 625,
                    "size": 10090,
                    "mime": "image/webp",
                    "label": "Large"
                  }
                },
                "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp 500w,…",
                "focalPoint": null
              }
            ],
            "inclusions": null,
            "exclusions": null,
            "sightseeing": null,
            "activity": null
          }
        ],
        "seo": {
          "meta_title": "Kashmir Great Lakes Trek | Trip Quickly",
          "meta_description": "Seven alpine lakes, flower meadows and the best campsites of the Himalaya — with experienced trek leaders.",
          "keywords": null,
          "canonical_url": null,
          "og_image": {
            "id": 4,
            "name": "kashmir.jpg",
            "alternativeText": "Kashmir Valley (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 37348,
            "url": "/uploads/dummy/dummy-kashmir-6a78d2.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:31.000Z",
            "updatedAt": "2026-12-12T13:17:31.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-kashmir-6a78d2.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                "width": 245,
                "height": 156,
                "size": 2056,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                "width": 500,
                "height": 313,
                "size": 4408,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                "width": 750,
                "height": 469,
                "size": 7062,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                "width": 1000,
                "height": 625,
                "size": 10090,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp 500w,…",
            "focalPoint": null
          },
          "no_index": false
        },
        "package_data": {
          "enabled": true,
          "trip_scope": "National",
          "regular_price": 18500,
          "min_persons": 1,
          "max_persons": 12,
          "overbook_seats": null,
          "variants": [],
          "travel_dates": [
            {
              "date": "2027-01-09",
              "seats": 20,
              "min_persons": null,
              "max_persons": null,
              "sales": [
                {
                  "price": 16900,
                  "start_date": "2026-12-09",
                  "end_date": "2026-12-24"
                }
              ]
            }
          ]
        },
        "author": {
          "id": 3,
          "firstname": "Diya",
          "lastname": "Kapoor",
          "username": null
        },
        "status": "published",
        "publishedAt": "2026-12-14T18:45:22.000Z",
        "scheduledAt": null,
        "isFeatured": true,
        "createdAt": "2026-12-12T13:17:41.000Z",
        "updatedAt": "2026-12-14T18:45:22.000Z"
      }
    }
  },
  "store.package.bySlug": {
    "data": {
      "type": "group-package",
      "id": 1,
      "name": "Kashmir Great Lakes Trek",
      "currency": "INR",
      "packageType": "Group Package",
      "rating": {
        "average": 5,
        "count": 1
      },
      "bookingStyle": "fixed-dates",
      "travelDate": {
        "required": true,
        "choose": "fixed-date",
        "dates": [
          "2027-02-20"
        ],
        "closesDaysBefore": 60
      },
      "price": 16650,
      "priceHtml": "₹16,650.00",
      "regularPrice": 18500,
      "salePrice": 16650,
      "priceSplit": {
        "price": 15857.14,
        "tax": 792.86,
        "total": 16650,
        "taxRate": 5
      },
      "regularPriceSplit": {
        "price": 17619.05,
        "tax": 880.95,
        "total": 18500,
        "taxRate": 5
      },
      "pricesIncludeTax": true,
      "taxRate": 5,
      "onSale": true,
      "activeSale": {
        "price": 16650,
        "startDate": "2026-12-12",
        "endDate": "2026-12-18",
        "travelDate": "2027-02-20",
        "bookableOnline": true
      },
      "sales": [
        {
          "price": 16650,
          "startDate": "2026-12-12",
          "endDate": "2026-12-18",
          "status": "running",
          "offer": "Weekend flash sale (demo)",
          "travelDates": [
            "2027-02-20"
          ]
        }
      ],
      "percentageOfSales": 10,
      "salesPriceSplit": {
        "price": 15857.14,
        "tax": 792.86,
        "total": 16650,
        "taxRate": 5
      },
      "fixedDates": [
        {
          "date": "2027-01-09",
          "bookable": false,
          "price": 15210,
          "priceSplit": {
            "price": 14485.71,
            "tax": 724.29,
            "total": 15210,
            "taxRate": 5
          },
          "regularPrice": 18500,
          "onSale": true,
          "activeSale": {
            "price": 16900,
            "startDate": "2026-12-09",
            "endDate": "2026-12-24",
            "status": "running"
          },
          "sales": [
            {
              "price": 16900,
              "startDate": "2026-12-09",
              "endDate": "2026-12-24",
              "status": "running"
            }
          ],
          "percentageOfSales": 17.78,
          "salesPriceSplit": {
            "price": 14485.71,
            "tax": 724.29,
            "total": 15210,
            "taxRate": 5
          },
          "persons": {
            "min": 1,
            "max": 12
          },
          "seats": 20,
          "seatsLeft": 20,
          "soldOut": false,
          "bookingClosed": true,
          "festival": null,
          "offer": {
            "id": 2,
            "name": "Weekend flash sale (demo)",
            "badge": "Flash sale",
            "key": "2:0",
            "endsAt": "2026-12-16T23:59",
            "minPersons": 2,
            "maxPersons": null
          }
        }
      ],
      "persons": {
        "min": 1,
        "max": 12,
        "seatsPerTravelDate": null
      },
      "festival": null,
      "offer": {
        "id": 2,
        "name": "Weekend flash sale (demo)",
        "badge": "Flash sale",
        "key": "2:0",
        "endsAt": "2026-12-16T23:59",
        "minPersons": 2,
        "maxPersons": null
      },
      "fromDate": "2027-02-20",
      "beforeOffer": 18500,
      "purchasable": true,
      "variants": [],
      "entry": {
        "id": 1,
        "title": "Kashmir Great Lakes Trek",
        "slug": "kashmir-great-lakes-trek",
        "destinations": [
          {
            "id": 4,
            "name": "Srinagar",
            "slug": "srinagar",
            "level": "Place",
            "code": null,
            "region": "National",
            "full_path": "India › North India › Jammu & Kashmir › Srinagar",
            "short_description": "Srinagar — tours, hotels and travel tips.",
            "description": "<p>Discover Srinagar with Trip Quickly.</p>",
            "status": "published",
            "publishedAt": "2026-12-12T13:17:37.000Z",
            "isFeatured": false,
            "createdAt": "2026-12-12T13:17:37.000Z",
            "updatedAt": "2026-12-12T13:17:37.000Z"
          }
        ],
        "categories": [
          {
            "id": 3,
            "name": "Himalayan Treks",
            "slug": "himalayan-treks",
            "level": 3,
            "full_path": "Adventure › Trekking › Himalayan Treks",
            "sort_order": 0,
            "short_description": "Himalayan Treks packages.",
            "description": null,
            "status": "published",
            "publishedAt": "2026-12-12T13:17:38.000Z",
            "isFeatured": false,
            "createdAt": "2026-12-12T13:17:38.000Z",
            "updatedAt": "2026-12-12T13:17:38.000Z"
          }
        ],
        "duration_days": 7,
        "duration_nights": 6,
        "hotel_category_rating": "3 Star",
        "train_ticket_included": false,
        "flight_ticket_included": false,
        "excerpt": "Seven alpine lakes, flower meadows and the best campsites of the Himalaya — with experienced trek leaders.",
        "description": "<p>Seven alpine lakes, flower meadows and the best campsites of the Himalaya — with experienced trek leaders.</p>",
        "featured_image": {
          "id": 4,
          "name": "kashmir.jpg",
          "alternativeText": "Kashmir Valley (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 37348,
          "url": "/uploads/dummy/dummy-kashmir-6a78d2.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:31.000Z",
          "updatedAt": "2026-12-12T13:17:31.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-kashmir-6a78d2.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
              "width": 245,
              "height": 156,
              "size": 2056,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
              "width": 500,
              "height": 313,
              "size": 4408,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
              "width": 750,
              "height": 469,
              "size": 7062,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
              "width": 1000,
              "height": 625,
              "size": 10090,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp 500w,…",
          "focalPoint": null
        },
        "gallery": [
          {
            "id": 4,
            "name": "kashmir.jpg",
            "alternativeText": "Kashmir Valley (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 37348,
            "url": "/uploads/dummy/dummy-kashmir-6a78d2.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:31.000Z",
            "updatedAt": "2026-12-12T13:17:31.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-kashmir-6a78d2.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                "width": 245,
                "height": 156,
                "size": 2056,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                "width": 500,
                "height": 313,
                "size": 4408,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                "width": 750,
                "height": 469,
                "size": 7062,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                "width": 1000,
                "height": 625,
                "size": 10090,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp 500w,…",
            "focalPoint": null
          }
        ],
        "inclusions": null,
        "itinerary": [
          {
            "day": 1,
            "title": "Arrive in Srinagar",
            "description": "<p>Airport pick-up, shikara ride on Dal Lake and a night on a houseboat.</p>",
            "meals": "Full board",
            "photos": [
              {
                "id": 4,
                "name": "kashmir.jpg",
                "alternativeText": "Kashmir Valley (demo image)",
                "caption": null,
                "width": 1600,
                "height": 1000,
                "mime": "image/jpeg",
                "ext": ".jpg",
                "size": 37348,
                "url": "/uploads/dummy/dummy-kashmir-6a78d2.jpg",
                "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                "folderId": null,
                "kind": "image",
                "createdAt": "2026-12-12T13:17:31.000Z",
                "updatedAt": "2026-12-12T13:17:31.000Z",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-kashmir-6a78d2.jpg",
                "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                "formats": {
                  "thumbnail": {
                    "url": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                    "width": 245,
                    "height": 156,
                    "size": 2056,
                    "mime": "image/webp",
                    "label": "Thumbnail"
                  },
                  "small": {
                    "url": "/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                    "width": 500,
                    "height": 313,
                    "size": 4408,
                    "mime": "image/webp",
                    "label": "Small"
                  },
                  "medium": {
                    "url": "/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                    "width": 750,
                    "height": 469,
                    "size": 7062,
                    "mime": "image/webp",
                    "label": "Medium"
                  },
                  "large": {
                    "url": "/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                    "width": 1000,
                    "height": 625,
                    "size": 10090,
                    "mime": "image/webp",
                    "label": "Large"
                  }
                },
                "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp 500w,…",
                "focalPoint": null
              }
            ],
            "inclusions": null,
            "exclusions": null,
            "sightseeing": null,
            "activity": null
          }
        ],
        "seo": {
          "meta_title": "Kashmir Great Lakes Trek | Trip Quickly",
          "meta_description": "Seven alpine lakes, flower meadows and the best campsites of the Himalaya — with experienced trek leaders.",
          "keywords": null,
          "canonical_url": null,
          "og_image": {
            "id": 4,
            "name": "kashmir.jpg",
            "alternativeText": "Kashmir Valley (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 37348,
            "url": "/uploads/dummy/dummy-kashmir-6a78d2.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:31.000Z",
            "updatedAt": "2026-12-12T13:17:31.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-kashmir-6a78d2.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-kashmir-6a78d2.webp",
                "width": 245,
                "height": 156,
                "size": 2056,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp",
                "width": 500,
                "height": 313,
                "size": 4408,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-kashmir-6a78d2.webp",
                "width": 750,
                "height": 469,
                "size": 7062,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-kashmir-6a78d2.webp",
                "width": 1000,
                "height": 625,
                "size": 10090,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-kashmir-6a78d2.webp 500w,…",
            "focalPoint": null
          },
          "no_index": false
        },
        "package_data": {
          "enabled": true,
          "trip_scope": "National",
          "regular_price": 18500,
          "min_persons": 1,
          "max_persons": 12,
          "overbook_seats": null,
          "variants": [],
          "travel_dates": [
            {
              "date": "2027-01-09",
              "seats": 20,
              "min_persons": null,
              "max_persons": null,
              "sales": [
                {
                  "price": 16900,
                  "start_date": "2026-12-09",
                  "end_date": "2026-12-24"
                }
              ]
            }
          ]
        },
        "author": {
          "id": 3,
          "firstname": "Diya",
          "lastname": "Kapoor",
          "username": null
        },
        "status": "published",
        "publishedAt": "2026-12-14T18:45:22.000Z",
        "scheduledAt": null,
        "isFeatured": true,
        "createdAt": "2026-12-12T13:17:41.000Z",
        "updatedAt": "2026-12-14T18:45:22.000Z"
      }
    }
  },
  "store.package.reviews": {
    "data": [
      {
        "id": 1,
        "name": "Priya Sharma",
        "rating": 5,
        "ratings": {},
        "title": "Perfectly organised",
        "body": "Everything from pick-up to drop was on time. Our guide knew every place and the hotels were better than expected.",
        "tripType": "couple",
        "travelDate": "2026-12",
        "verified": true,
        "reply": null,
        "repliedAt": null,
        "createdAt": "2026-12-12T13:17:48.000Z"
      }
    ],
    "meta": {
      "summary": {
        "count": 1,
        "average": 5,
        "stars": {
          "1": 0,
          "2": 0,
          "3": 0,
          "4": 0,
          "5": 1
        },
        "parts": []
      },
      "pagination": {
        "page": 1,
        "perPage": 10,
        "total": 1,
        "pageCount": 1
      }
    }
  },
  "store.cart.create": {
    "data": {
      "token": "…",
      "currency": "INR",
      "pricesIncludeTax": true,
      "taxLabel": "GST",
      "items": [],
      "coupons": [],
      "notices": [],
      "errors": [],
      "travellers": 0,
      "totals": {
        "subtotal": 0,
        "discount": 0,
        "tax": 0,
        "tcs": 0,
        "total": 0,
        "taxIncluded": 0,
        "subtotalInclTax": 0,
        "discountInclTax": 0,
        "totalHtml": "₹0.00"
      },
      "tcsLabel": "TCS",
      "needsPayment": false,
      "paymentPlan": null,
      "paymentMethods": [
        {
          "id": "razorpay",
          "title": "Razorpay"
        }
      ],
      "expiresAt": "2026-12-23T14:59:25.757Z"
    }
  },
  "store.cart.add": {
    "data": {
      "token": "…",
      "currency": "INR",
      "pricesIncludeTax": true,
      "taxLabel": "GST",
      "items": [
        {
          "key": "…",
          "type": "group-package",
          "id": 1,
          "name": "Kashmir Great Lakes Trek",
          "sku": null,
          "quantity": 2,
          "travelDate": "2027-02-20",
          "unitPrice": 16650,
          "unitPriceSplit": {
            "price": 15857.14,
            "tax": 792.86,
            "total": 16650,
            "taxRate": 5
          },
          "regularPrice": 18500,
          "subtotal": 33300,
          "discount": 0,
          "tax": 1585.71,
          "tcs": 0,
          "tripScope": "national",
          "total": 33300,
          "beforeTax": 31714.29,
          "festival": null,
          "offer": {
            "name": "Weekend flash sale (demo)",
            "endsAt": "2026-12-16T23:59"
          },
          "variant": null,
          "errors": []
        }
      ],
      "coupons": [],
      "notices": [],
      "errors": [],
      "travellers": 2,
      "totals": {
        "subtotal": 31714.29,
        "discount": 0,
        "tax": 1585.71,
        "tcs": 0,
        "total": 33300,
        "taxIncluded": 1585.71,
        "subtotalInclTax": 33300,
        "discountInclTax": 0,
        "totalHtml": "₹33,300.00"
      },
      "tcsLabel": "TCS",
      "needsPayment": true,
      "paymentPlan": [
        {
          "no": 1,
          "label": "1st payment — at booking",
          "percent": 25,
          "dueDate": "2026-12-16",
          "amount": 8325
        }
      ],
      "paymentMethods": [
        {
          "id": "razorpay",
          "title": "Razorpay"
        }
      ],
      "expiresAt": "2026-12-23T14:59:25.816Z"
    }
  },
  "store.cart.update": {
    "data": {
      "token": "…",
      "currency": "INR",
      "pricesIncludeTax": true,
      "taxLabel": "GST",
      "items": [
        {
          "key": "…",
          "type": "group-package",
          "id": 1,
          "name": "Kashmir Great Lakes Trek",
          "sku": null,
          "quantity": 3,
          "travelDate": "2027-02-20",
          "unitPrice": 16650,
          "unitPriceSplit": {
            "price": 15857.14,
            "tax": 792.86,
            "total": 16650,
            "taxRate": 5
          },
          "regularPrice": 18500,
          "subtotal": 49950,
          "discount": 0,
          "tax": 2378.57,
          "tcs": 0,
          "tripScope": "national",
          "total": 49950,
          "beforeTax": 47571.43,
          "festival": null,
          "offer": {
            "name": "Weekend flash sale (demo)",
            "endsAt": "2026-12-16T23:59"
          },
          "variant": null,
          "errors": []
        }
      ],
      "coupons": [],
      "notices": [],
      "errors": [],
      "travellers": 3,
      "totals": {
        "subtotal": 47571.43,
        "discount": 0,
        "tax": 2378.57,
        "tcs": 0,
        "total": 49950,
        "taxIncluded": 2378.57,
        "subtotalInclTax": 49950,
        "discountInclTax": 0,
        "totalHtml": "₹49,950.00"
      },
      "tcsLabel": "TCS",
      "needsPayment": true,
      "paymentPlan": [
        {
          "no": 1,
          "label": "1st payment — at booking",
          "percent": 25,
          "dueDate": "2026-12-16",
          "amount": 12487.5
        }
      ],
      "paymentMethods": [
        {
          "id": "razorpay",
          "title": "Razorpay"
        }
      ],
      "expiresAt": "2026-12-23T14:59:25.888Z"
    }
  },
  "customer.coupons.validate": {
    "data": {
      "valid": true,
      "code": "welcome10",
      "description": "10% off your first booking (demo)",
      "discountType": "percent",
      "amount": 10,
      "appliesTo": "all",
      "expiresAt": "2027-06-10",
      "minSpend": null,
      "maxSpend": null,
      "personal": false,
      "note": "Final check (packages / hotels, minimum spend, one per customer) happens in the cart or the hotel quote."
    }
  },
  "store.cart.coupon.add": {
    "data": {
      "token": "…",
      "currency": "INR",
      "pricesIncludeTax": true,
      "taxLabel": "GST",
      "items": [
        {
          "key": "…",
          "type": "group-package",
          "id": 1,
          "name": "Kashmir Great Lakes Trek",
          "sku": null,
          "quantity": 3,
          "travelDate": "2027-02-20",
          "unitPrice": 16650,
          "unitPriceSplit": {
            "price": 15857.14,
            "tax": 792.86,
            "total": 16650,
            "taxRate": 5
          },
          "regularPrice": 18500,
          "subtotal": 49950,
          "discount": 4995,
          "tax": 2140.71,
          "tcs": 0,
          "tripScope": "national",
          "total": 44955,
          "beforeTax": 42814.29,
          "festival": null,
          "offer": {
            "name": "Weekend flash sale (demo)",
            "endsAt": "2026-12-16T23:59"
          },
          "variant": null,
          "errors": []
        }
      ],
      "coupons": [
        {
          "code": "welcome10",
          "discount": 4995,
          "type": "percent"
        }
      ],
      "notices": [],
      "errors": [],
      "travellers": 3,
      "totals": {
        "subtotal": 47571.43,
        "discount": 4757.14,
        "tax": 2140.71,
        "tcs": 0,
        "total": 44955,
        "taxIncluded": 2140.71,
        "subtotalInclTax": 49950,
        "discountInclTax": 4995,
        "totalHtml": "₹44,955.00"
      },
      "tcsLabel": "TCS",
      "needsPayment": true,
      "paymentPlan": [
        {
          "no": 1,
          "label": "1st payment — at booking",
          "percent": 25,
          "dueDate": "2026-12-16",
          "amount": 11238.75
        }
      ],
      "paymentMethods": [
        {
          "id": "razorpay",
          "title": "Razorpay"
        }
      ],
      "expiresAt": "2026-12-23T14:59:25.992Z"
    }
  },
  "store.cart.view": {
    "data": {
      "token": "…",
      "currency": "INR",
      "pricesIncludeTax": true,
      "taxLabel": "GST",
      "items": [
        {
          "key": "…",
          "type": "group-package",
          "id": 1,
          "name": "Kashmir Great Lakes Trek",
          "sku": null,
          "quantity": 3,
          "travelDate": "2027-02-20",
          "unitPrice": 16650,
          "unitPriceSplit": {
            "price": 15857.14,
            "tax": 792.86,
            "total": 16650,
            "taxRate": 5
          },
          "regularPrice": 18500,
          "subtotal": 49950,
          "discount": 4995,
          "tax": 2140.71,
          "tcs": 0,
          "tripScope": "national",
          "total": 44955,
          "beforeTax": 42814.29,
          "festival": null,
          "offer": {
            "name": "Weekend flash sale (demo)",
            "endsAt": "2026-12-16T23:59"
          },
          "variant": null,
          "errors": []
        }
      ],
      "coupons": [
        {
          "code": "welcome10",
          "discount": 4995,
          "type": "percent"
        }
      ],
      "notices": [],
      "errors": [],
      "travellers": 3,
      "totals": {
        "subtotal": 47571.43,
        "discount": 4757.14,
        "tax": 2140.71,
        "tcs": 0,
        "total": 44955,
        "taxIncluded": 2140.71,
        "subtotalInclTax": 49950,
        "discountInclTax": 4995,
        "totalHtml": "₹44,955.00"
      },
      "tcsLabel": "TCS",
      "needsPayment": true,
      "paymentPlan": [
        {
          "no": 1,
          "label": "1st payment — at booking",
          "percent": 25,
          "dueDate": "2026-12-16",
          "amount": 11238.75
        }
      ],
      "paymentMethods": [
        {
          "id": "razorpay",
          "title": "Razorpay"
        }
      ],
      "expiresAt": "2026-12-23T14:59:25.000Z"
    }
  },
  "store.cart.coupon.remove": {
    "data": {
      "token": "…",
      "currency": "INR",
      "pricesIncludeTax": true,
      "taxLabel": "GST",
      "items": [
        {
          "key": "…",
          "type": "group-package",
          "id": 1,
          "name": "Kashmir Great Lakes Trek",
          "sku": null,
          "quantity": 3,
          "travelDate": "2027-02-20",
          "unitPrice": 16650,
          "unitPriceSplit": {
            "price": 15857.14,
            "tax": 792.86,
            "total": 16650,
            "taxRate": 5
          },
          "regularPrice": 18500,
          "subtotal": 49950,
          "discount": 0,
          "tax": 2378.57,
          "tcs": 0,
          "tripScope": "national",
          "total": 49950,
          "beforeTax": 47571.43,
          "festival": null,
          "offer": {
            "name": "Weekend flash sale (demo)",
            "endsAt": "2026-12-16T23:59"
          },
          "variant": null,
          "errors": []
        }
      ],
      "coupons": [],
      "notices": [],
      "errors": [],
      "travellers": 3,
      "totals": {
        "subtotal": 47571.43,
        "discount": 0,
        "tax": 2378.57,
        "tcs": 0,
        "total": 49950,
        "taxIncluded": 2378.57,
        "subtotalInclTax": 49950,
        "discountInclTax": 0,
        "totalHtml": "₹49,950.00"
      },
      "tcsLabel": "TCS",
      "needsPayment": true,
      "paymentPlan": [
        {
          "no": 1,
          "label": "1st payment — at booking",
          "percent": 25,
          "dueDate": "2026-12-16",
          "amount": 12487.5
        }
      ],
      "paymentMethods": [
        {
          "id": "razorpay",
          "title": "Razorpay"
        }
      ],
      "expiresAt": "2026-12-23T14:59:26.122Z"
    }
  },
  "store.cart.remove": {
    "data": {
      "token": "…",
      "currency": "INR",
      "pricesIncludeTax": true,
      "taxLabel": "GST",
      "items": [],
      "coupons": [],
      "notices": [],
      "errors": [],
      "travellers": 0,
      "totals": {
        "subtotal": 0,
        "discount": 0,
        "tax": 0,
        "tcs": 0,
        "total": 0,
        "taxIncluded": 0,
        "subtotalInclTax": 0,
        "discountInclTax": 0,
        "totalHtml": "₹0.00"
      },
      "tcsLabel": "TCS",
      "needsPayment": false,
      "paymentPlan": null,
      "paymentMethods": [
        {
          "id": "razorpay",
          "title": "Razorpay"
        }
      ],
      "expiresAt": "2026-12-23T14:59:26.174Z"
    }
  },
  "store.cart.clear": {
    "data": {
      "token": "…",
      "currency": "INR",
      "pricesIncludeTax": true,
      "taxLabel": "GST",
      "items": [],
      "coupons": [],
      "notices": [],
      "errors": [],
      "travellers": 0,
      "totals": {
        "subtotal": 0,
        "discount": 0,
        "tax": 0,
        "tcs": 0,
        "total": 0,
        "taxIncluded": 0,
        "subtotalInclTax": 0,
        "discountInclTax": 0,
        "totalHtml": "₹0.00"
      },
      "tcsLabel": "TCS",
      "needsPayment": false,
      "paymentPlan": null,
      "paymentMethods": [
        {
          "id": "razorpay",
          "title": "Razorpay"
        }
      ],
      "expiresAt": "2026-12-23T14:59:26.000Z"
    }
  },
  "store.checkout": {
    "data": {
      "order": {
        "number": "TQ-1037",
        "key": "wc_order_…",
        "status": "pending",
        "statusLabel": "Pending payment",
        "currency": "INR",
        "pricesIncludeTax": true,
        "totals": {
          "subtotal": 31714.29,
          "discount": 0,
          "tax": 1585.71,
          "tcs": 0,
          "total": 33300,
          "taxIncluded": 1585.71,
          "subtotalInclTax": 33300,
          "discountInclTax": 0,
          "refunded": 0
        },
        "taxLabel": "GST",
        "tcsLabel": "TCS",
        "payments": {
          "plan": "installments",
          "travelDate": "2027-02-20",
          "paid": 0,
          "balance": 33300,
          "dueNow": 8325,
          "overdue": 0,
          "next": {
            "label": "2nd payment — 60 days before travel",
            "dueDate": "2026-12-22",
            "amount": 8325
          },
          "installments": [
            {
              "no": 1,
              "label": "1st payment — at booking",
              "dueDate": "2026-12-16",
              "amount": 8325,
              "paid": 0,
              "status": "due"
            }
          ],
          "canPayOnline": true,
          "payUrl": "/api/store/orders/wc_order_…/pay",
          "officePayment": "Cash deposit at our office."
        },
        "wallet": {
          "key": "wlt_…",
          "balance": 0
        },
        "cancellation": {
          "canCancel": true,
          "status": "pending",
          "travelDate": "2027-02-20",
          "days": 66,
          "percent": 0,
          "paid": 0,
          "charge": 0,
          "refund": 0,
          "refundTo": "wallet",
          "policyText": "31+ days before travel: no charge · 16–30 days before: 25% charge · 8–15 days before: 50% charge · 4–7 days before: 75% charge · 0–3 days before: 100% charge",
          "slabs": [
            {
              "fromDays": 31,
              "percent": 0
            }
          ],
          "paidText": "₹0.00",
          "chargeText": "₹0.00",
          "refundText": "₹0.00"
        },
        "items": [
          {
            "type": "group-package",
            "id": 1,
            "name": "Kashmir Great Lakes Trek",
            "sku": null,
            "travelDate": "2027-02-20",
            "quantity": 2,
            "unitPrice": 16650,
            "unitPriceSplit": {
              "price": 15857.14,
              "tax": 792.86,
              "total": 16650,
              "taxRate": 5
            },
            "subtotal": 33300,
            "discount": 0,
            "tax": 1585.71,
            "tcs": 0,
            "total": 33300,
            "beforeTax": 31714.29
          }
        ],
        "coupons": [],
        "billing": {
          "firstName": "Ravi",
          "lastName": "Kumar",
          "email": "ravi@example.com",
          "phone": "+91 98765 43210",
          "address1": "",
          "address2": "",
          "city": "",
          "state": "",
          "postcode": "",
          "country": "IN",
          "whatsappSame": true,
          "whatsapp": null
        },
        "travellers": [
          {
            "name": "Ravi Kumar",
            "age": 34,
            "gender": "male"
          }
        ],
        "customerNote": null,
        "paymentMethod": "razorpay",
        "paymentMethodTitle": "Razorpay",
        "paid": false,
        "paidAt": null,
        "createdAt": "2026-12-16T14:59:26.360Z",
        "invoice": {
          "available": false,
          "number": null,
          "issuedAt": null,
          "url": null
        }
      },
      "payment": {
        "method": "razorpay",
        "required": true,
        "provider": "razorpay",
        "keyId": "rzp_test_…",
        "razorpayOrderId": "order_…",
        "amount": 832500,
        "currency": "INR",
        "name": "Trip Quickly",
        "description": "Booking TQ-1037",
        "prefill": {
          "name": "Ravi Kumar",
          "email": "ravi@example.com",
          "contact": "+91 98765 43210"
        },
        "verifyUrl": "/api/store/payments/razorpay/verify",
        "schedule": {
          "plan": "installments",
          "travelDate": "2027-02-20",
          "paid": 0,
          "balance": 33300,
          "dueNow": 8325,
          "overdue": 0,
          "next": {
            "label": "2nd payment — 60 days before travel",
            "dueDate": "2026-12-22",
            "amount": 8325
          },
          "installments": [
            {
              "no": 1,
              "label": "1st payment — at booking",
              "dueDate": "2026-12-16",
              "amount": 8325,
              "paid": 0,
              "status": "due"
            }
          ],
          "canPayOnline": true,
          "payUrl": "/api/store/orders/wc_order_…/pay",
          "officePayment": "Cash deposit at our office."
        }
      }
    }
  },
  "store.razorpay.verify": {
    "data": {
      "number": "TQ-1037",
      "key": "wc_order_…",
      "status": "partially-paid",
      "statusLabel": "Partly paid",
      "currency": "INR",
      "pricesIncludeTax": true,
      "totals": {
        "subtotal": 31714.29,
        "discount": 0,
        "tax": 1585.71,
        "tcs": 0,
        "total": 33300,
        "taxIncluded": 1585.71,
        "subtotalInclTax": 33300,
        "discountInclTax": 0,
        "refunded": 0
      },
      "taxLabel": "GST",
      "tcsLabel": "TCS",
      "payments": {
        "plan": "installments",
        "travelDate": "2027-02-20",
        "paid": 8325,
        "balance": 24975,
        "dueNow": 0,
        "overdue": 0,
        "next": {
          "label": "2nd payment — 60 days before travel",
          "dueDate": "2026-12-22",
          "amount": 8325
        },
        "installments": [
          {
            "no": 1,
            "label": "1st payment — at booking",
            "dueDate": "2026-12-16",
            "amount": 8325,
            "paid": 8325,
            "status": "paid"
          }
        ],
        "canPayOnline": true,
        "payUrl": "/api/store/orders/wc_order_…/pay",
        "officePayment": "Cash deposit at our office."
      },
      "wallet": {
        "key": "wlt_…",
        "balance": 0
      },
      "cancellation": {
        "canCancel": true,
        "status": "partially-paid",
        "travelDate": "2027-02-20",
        "days": 66,
        "percent": 0,
        "paid": 8325,
        "charge": 0,
        "refund": 8325,
        "refundTo": "wallet",
        "policyText": "31+ days before travel: no charge · 16–30 days before: 25% charge · 8–15 days before: 50% charge · 4–7 days before: 75% charge · 0–3 days before: 100% charge",
        "slabs": [
          {
            "fromDays": 31,
            "percent": 0
          }
        ],
        "paidText": "₹8,325.00",
        "chargeText": "₹0.00",
        "refundText": "₹8,325.00"
      },
      "items": [
        {
          "type": "group-package",
          "id": 1,
          "name": "Kashmir Great Lakes Trek",
          "sku": null,
          "travelDate": "2027-02-20",
          "quantity": 2,
          "unitPrice": 16650,
          "unitPriceSplit": {
            "price": 15857.14,
            "tax": 792.86,
            "total": 16650,
            "taxRate": 5
          },
          "subtotal": 33300,
          "discount": 0,
          "tax": 1585.71,
          "tcs": 0,
          "total": 33300,
          "beforeTax": 31714.29
        }
      ],
      "coupons": [],
      "billing": {
        "firstName": "Ravi",
        "lastName": "Kumar",
        "email": "ravi@example.com",
        "phone": "+91 98765 43210",
        "address1": "",
        "address2": "",
        "city": "",
        "state": "",
        "postcode": "",
        "country": "IN",
        "whatsappSame": true,
        "whatsapp": null
      },
      "travellers": [
        {
          "name": "Ravi Kumar",
          "age": 34,
          "gender": "male"
        }
      ],
      "customerNote": null,
      "paymentMethod": "razorpay",
      "paymentMethodTitle": "Razorpay",
      "paid": false,
      "paidAt": null,
      "createdAt": "2026-12-16T14:59:26.000Z",
      "invoice": {
        "available": true,
        "number": null,
        "issuedAt": null,
        "url": "/api/store/orders/wc_order_…/invoice"
      }
    }
  },
  "store.order": {
    "data": {
      "number": "TQ-1037",
      "key": "wc_order_…",
      "status": "partially-paid",
      "statusLabel": "Partly paid",
      "currency": "INR",
      "pricesIncludeTax": true,
      "totals": {
        "subtotal": 31714.29,
        "discount": 0,
        "tax": 1585.71,
        "tcs": 0,
        "total": 33300,
        "taxIncluded": 1585.71,
        "subtotalInclTax": 33300,
        "discountInclTax": 0,
        "refunded": 0
      },
      "taxLabel": "GST",
      "tcsLabel": "TCS",
      "payments": {
        "plan": "installments",
        "travelDate": "2027-02-20",
        "paid": 8325,
        "balance": 24975,
        "dueNow": 0,
        "overdue": 0,
        "next": {
          "label": "2nd payment — 60 days before travel",
          "dueDate": "2026-12-22",
          "amount": 8325
        },
        "installments": [
          {
            "no": 1,
            "label": "1st payment — at booking",
            "dueDate": "2026-12-16",
            "amount": 8325,
            "paid": 8325,
            "status": "paid"
          }
        ],
        "canPayOnline": true,
        "payUrl": "/api/store/orders/wc_order_…/pay",
        "officePayment": "Cash deposit at our office."
      },
      "wallet": {
        "key": "wlt_…",
        "balance": 0
      },
      "cancellation": {
        "canCancel": true,
        "status": "partially-paid",
        "travelDate": "2027-02-20",
        "days": 66,
        "percent": 0,
        "paid": 8325,
        "charge": 0,
        "refund": 8325,
        "refundTo": "wallet",
        "policyText": "31+ days before travel: no charge · 16–30 days before: 25% charge · 8–15 days before: 50% charge · 4–7 days before: 75% charge · 0–3 days before: 100% charge",
        "slabs": [
          {
            "fromDays": 31,
            "percent": 0
          }
        ],
        "paidText": "₹8,325.00",
        "chargeText": "₹0.00",
        "refundText": "₹8,325.00"
      },
      "items": [
        {
          "type": "group-package",
          "id": 1,
          "name": "Kashmir Great Lakes Trek",
          "sku": null,
          "travelDate": "2027-02-20",
          "quantity": 2,
          "unitPrice": 16650,
          "unitPriceSplit": {
            "price": 15857.14,
            "tax": 792.86,
            "total": 16650,
            "taxRate": 5
          },
          "subtotal": 33300,
          "discount": 0,
          "tax": 1585.71,
          "tcs": 0,
          "total": 33300,
          "beforeTax": 31714.29
        }
      ],
      "coupons": [],
      "billing": {
        "firstName": "Ravi",
        "lastName": "Kumar",
        "email": "ravi@example.com",
        "phone": "+91 98765 43210",
        "address1": "",
        "address2": "",
        "city": "",
        "state": "",
        "postcode": "",
        "country": "IN",
        "whatsappSame": true,
        "whatsapp": null
      },
      "travellers": [
        {
          "name": "Ravi Kumar",
          "age": 34,
          "gender": "male"
        }
      ],
      "customerNote": null,
      "paymentMethod": "razorpay",
      "paymentMethodTitle": "Razorpay",
      "paid": false,
      "paidAt": null,
      "createdAt": "2026-12-16T14:59:26.000Z",
      "invoice": {
        "available": true,
        "number": null,
        "issuedAt": null,
        "url": "/api/store/orders/wc_order_…/invoice"
      },
      "notes": []
    }
  },
  "store.order.pay": {
    "data": {
      "payment": {
        "provider": "razorpay",
        "keyId": "rzp_test_…",
        "razorpayOrderId": "order_…",
        "amount": 2871000,
        "currency": "INR",
        "name": "Trip Quickly",
        "description": "Booking TQ-1038",
        "prefill": {
          "name": "Ravi Kumar",
          "email": "ravi@example.com",
          "contact": "+91 98765 43210"
        },
        "verifyUrl": "/api/store/payments/razorpay/verify"
      },
      "order": {
        "number": "TQ-1038",
        "key": "wc_order_…",
        "status": "on-hold",
        "statusLabel": "On hold",
        "currency": "INR",
        "pricesIncludeTax": true,
        "totals": {
          "subtotal": 54685.71,
          "discount": 0,
          "tax": 2734.29,
          "tcs": 0,
          "total": 57420,
          "taxIncluded": 2734.29,
          "subtotalInclTax": 57420,
          "discountInclTax": 0,
          "refunded": 0
        },
        "taxLabel": "GST",
        "tcsLabel": "TCS",
        "payments": {
          "plan": "installments",
          "travelDate": "2027-02-14",
          "paid": 0,
          "balance": 57420,
          "dueNow": 28710,
          "overdue": 0,
          "next": {
            "label": "3rd payment — 30 days before travel",
            "dueDate": "2027-01-15",
            "amount": 14355
          },
          "installments": [
            {
              "no": 1,
              "label": "1st payment — at booking",
              "dueDate": "2026-12-16",
              "amount": 14355,
              "paid": 0,
              "status": "due"
            }
          ],
          "canPayOnline": true,
          "payUrl": "/api/store/orders/wc_order_…/pay",
          "officePayment": "Cash deposit at our office."
        },
        "wallet": {
          "key": "wlt_…",
          "balance": 0
        },
        "cancellation": {
          "canCancel": true,
          "status": "on-hold",
          "travelDate": "2027-02-14",
          "days": 60,
          "percent": 0,
          "paid": 0,
          "charge": 0,
          "refund": 0,
          "refundTo": "wallet",
          "policyText": "31+ days before travel: no charge · 16–30 days before: 25% charge · 8–15 days before: 50% charge · 4–7 days before: 75% charge · 0–3 days before: 100% charge",
          "slabs": [
            {
              "fromDays": 31,
              "percent": 0
            }
          ],
          "paidText": "₹0.00",
          "chargeText": "₹0.00",
          "refundText": "₹0.00"
        },
        "items": [
          {
            "type": "personal-package",
            "id": 6,
            "name": "Andaman Island Hopper",
            "sku": null,
            "travelDate": "2027-02-14",
            "quantity": 2,
            "unitPrice": 28710,
            "unitPriceSplit": {
              "price": 27342.86,
              "tax": 1367.14,
              "total": 28710,
              "taxRate": 5
            },
            "subtotal": 57420,
            "discount": 0,
            "tax": 2734.29,
            "tcs": 0,
            "total": 57420,
            "beforeTax": 54685.71
          }
        ],
        "coupons": [],
        "billing": {
          "firstName": "Ravi",
          "lastName": "Kumar",
          "email": "ravi@example.com",
          "phone": "+91 98765 43210",
          "address1": "",
          "address2": "",
          "city": "",
          "state": "",
          "postcode": "",
          "country": "IN",
          "whatsappSame": true,
          "whatsapp": null
        },
        "travellers": [
          {
            "name": "Ravi Kumar",
            "age": 34,
            "gender": "male"
          }
        ],
        "customerNote": null,
        "paymentMethod": "pay_at_office",
        "paymentMethodTitle": "Cash deposit at our office",
        "paid": false,
        "paidAt": null,
        "createdAt": "2026-12-16T14:59:26.000Z",
        "invoice": {
          "available": true,
          "number": null,
          "issuedAt": null,
          "url": "/api/store/orders/wc_order_…/invoice"
        },
        "paymentInstructions": {
          "instructions": "Pay at our office within 48 hours to confirm your booking."
        }
      }
    }
  },
  "store.order.cancellation": {
    "data": {
      "canCancel": true,
      "status": "partially-paid",
      "travelDate": "2027-02-20",
      "days": 66,
      "percent": 0,
      "paid": 8325,
      "charge": 0,
      "refund": 8325,
      "refundTo": "wallet",
      "policyText": "31+ days before travel: no charge · 16–30 days before: 25% charge · 8–15 days before: 50% charge · 4–7 days before: 75% charge · 0–3 days before: 100% charge",
      "slabs": [
        {
          "fromDays": 31,
          "percent": 0
        }
      ],
      "paidText": "₹8,325.00",
      "chargeText": "₹0.00",
      "refundText": "₹8,325.00"
    }
  },
  "store.order.cancel#preview": {
    "data": {
      "preview": {
        "canCancel": true,
        "status": "partially-paid",
        "travelDate": "2027-02-20",
        "days": 66,
        "percent": 0,
        "paid": 8325,
        "charge": 0,
        "refund": 8325,
        "refundTo": "wallet",
        "policyText": "31+ days before travel: no charge · 16–30 days before: 25% charge · 8–15 days before: 50% charge · 4–7 days before: 75% charge · 0–3 days before: 100% charge",
        "slabs": [
          {
            "fromDays": 31,
            "percent": 0
          }
        ],
        "paidText": "₹8,325.00",
        "chargeText": "₹0.00",
        "refundText": "₹8,325.00"
      },
      "message": "Send { \"confirm\": true } to cancel."
    }
  },
  "store.webhook.razorpay": {
    "ok": true
  },
  "store.waitlist": {
    "data": {
      "id": 4,
      "status": "waiting",
      "message": "You are on the waitlist. We will contact you as soon as seats free up."
    }
  },
  "customer.me.packages": {
    "data": [
      {
        "id": 39,
        "number": "TQ-1039",
        "status": "on-hold",
        "travelDate": "2027-02-24",
        "currency": "INR",
        "total": 57420,
        "amountPaid": 0,
        "refunded": 0,
        "createdAt": "2026-12-16T14:59:27.000Z"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 10,
        "total": 3,
        "pageCount": 1
      },
      "linked": true
    }
  },
  "customer.me.package": {
    "data": {
      "id": 37,
      "number": "TQ-1037",
      "key": "wc_order_…",
      "status": "partially-paid",
      "statusLabel": "Partly paid",
      "currency": "INR",
      "pricesIncludeTax": true,
      "totals": {
        "subtotal": 31714.29,
        "discount": 0,
        "tax": 1585.71,
        "tcs": 0,
        "total": 33300,
        "taxIncluded": 1585.71,
        "subtotalInclTax": 33300,
        "discountInclTax": 0,
        "refunded": 0
      },
      "taxLabel": "GST",
      "tcsLabel": "TCS",
      "payments": {
        "plan": "installments",
        "travelDate": "2027-02-20",
        "paid": 8325,
        "balance": 24975,
        "dueNow": 0,
        "overdue": 0,
        "next": {
          "label": "2nd payment — 60 days before travel",
          "dueDate": "2026-12-22",
          "amount": 8325
        },
        "installments": [
          {
            "no": 1,
            "label": "1st payment — at booking",
            "dueDate": "2026-12-16",
            "amount": 8325,
            "paid": 8325,
            "status": "paid"
          }
        ],
        "canPayOnline": true,
        "payUrl": "/api/store/orders/wc_order_…/pay",
        "officePayment": "Cash deposit at our office."
      },
      "wallet": {
        "key": "wlt_…",
        "balance": 0
      },
      "cancellation": {
        "canCancel": true,
        "status": "partially-paid",
        "travelDate": "2027-02-20",
        "days": 66,
        "percent": 0,
        "paid": 8325,
        "charge": 0,
        "refund": 8325,
        "refundTo": "wallet",
        "policyText": "31+ days before travel: no charge · 16–30 days before: 25% charge · 8–15 days before: 50% charge · 4–7 days before: 75% charge · 0–3 days before: 100% charge",
        "slabs": [
          {
            "fromDays": 31,
            "percent": 0
          }
        ],
        "paidText": "₹8,325.00",
        "chargeText": "₹0.00",
        "refundText": "₹8,325.00"
      },
      "items": [
        {
          "type": "group-package",
          "id": 1,
          "name": "Kashmir Great Lakes Trek",
          "sku": null,
          "travelDate": "2027-02-20",
          "quantity": 2,
          "unitPrice": 16650,
          "unitPriceSplit": {
            "price": 15857.14,
            "tax": 792.86,
            "total": 16650,
            "taxRate": 5
          },
          "subtotal": 33300,
          "discount": 0,
          "tax": 1585.71,
          "tcs": 0,
          "total": 33300,
          "beforeTax": 31714.29
        }
      ],
      "coupons": [],
      "billing": {
        "firstName": "Ravi",
        "lastName": "Kumar",
        "email": "ravi@example.com",
        "phone": "+91 98765 43210",
        "address1": "",
        "address2": "",
        "city": "",
        "state": "",
        "postcode": "",
        "country": "IN",
        "whatsappSame": true,
        "whatsapp": null
      },
      "travellers": [
        {
          "name": "Ravi Kumar",
          "age": 34,
          "gender": "male"
        }
      ],
      "customerNote": null,
      "paymentMethod": "razorpay",
      "paymentMethodTitle": "Razorpay",
      "paid": false,
      "paidAt": null,
      "createdAt": "2026-12-16T14:59:26.000Z",
      "invoice": {
        "available": true,
        "number": "INV/2026-27/0016",
        "issuedAt": "2026-12-16T14:59:26.000Z",
        "url": "/api/store/orders/wc_order_…/invoice"
      },
      "notes": []
    }
  },
  "customer.me.package.cancellation": {
    "data": {
      "canCancel": true,
      "status": "partially-paid",
      "travelDate": "2027-02-20",
      "days": 66,
      "percent": 0,
      "paid": 8325,
      "charge": 0,
      "refund": 8325,
      "refundTo": "wallet",
      "policyText": "31+ days before travel: no charge · 16–30 days before: 25% charge · 8–15 days before: 50% charge · 4–7 days before: 75% charge · 0–3 days before: 100% charge",
      "slabs": [
        {
          "fromDays": 31,
          "percent": 0
        }
      ],
      "paidText": "₹8,325.00",
      "chargeText": "₹0.00",
      "refundText": "₹8,325.00"
    }
  },
  "customer.me.package.pay": {
    "data": {
      "payment": {
        "provider": "razorpay",
        "keyId": "rzp_test_…",
        "razorpayOrderId": "order_…",
        "amount": 2871000,
        "currency": "INR",
        "name": "Trip Quickly",
        "description": "Booking TQ-1038",
        "prefill": {
          "name": "Ravi Kumar",
          "email": "ravi@example.com",
          "contact": "+91 98765 43210"
        },
        "verifyUrl": "/api/store/payments/razorpay/verify"
      },
      "booking": {
        "number": "TQ-1038",
        "key": "wc_order_…",
        "status": "on-hold",
        "statusLabel": "On hold",
        "currency": "INR",
        "pricesIncludeTax": true,
        "totals": {
          "subtotal": 54685.71,
          "discount": 0,
          "tax": 2734.29,
          "tcs": 0,
          "total": 57420,
          "taxIncluded": 2734.29,
          "subtotalInclTax": 57420,
          "discountInclTax": 0,
          "refunded": 0
        },
        "taxLabel": "GST",
        "tcsLabel": "TCS",
        "payments": {
          "plan": "installments",
          "travelDate": "2027-02-14",
          "paid": 0,
          "balance": 57420,
          "dueNow": 28710,
          "overdue": 0,
          "next": {
            "label": "3rd payment — 30 days before travel",
            "dueDate": "2027-01-15",
            "amount": 14355
          },
          "installments": [
            {
              "no": 1,
              "label": "1st payment — at booking",
              "dueDate": "2026-12-16",
              "amount": 14355,
              "paid": 0,
              "status": "due"
            }
          ],
          "canPayOnline": true,
          "payUrl": "/api/store/orders/wc_order_…/pay",
          "officePayment": "Cash deposit at our office."
        },
        "wallet": {
          "key": "wlt_…",
          "balance": 0
        },
        "cancellation": {
          "canCancel": true,
          "status": "on-hold",
          "travelDate": "2027-02-14",
          "days": 60,
          "percent": 0,
          "paid": 0,
          "charge": 0,
          "refund": 0,
          "refundTo": "wallet",
          "policyText": "31+ days before travel: no charge · 16–30 days before: 25% charge · 8–15 days before: 50% charge · 4–7 days before: 75% charge · 0–3 days before: 100% charge",
          "slabs": [
            {
              "fromDays": 31,
              "percent": 0
            }
          ],
          "paidText": "₹0.00",
          "chargeText": "₹0.00",
          "refundText": "₹0.00"
        },
        "items": [
          {
            "type": "personal-package",
            "id": 6,
            "name": "Andaman Island Hopper",
            "sku": null,
            "travelDate": "2027-02-14",
            "quantity": 2,
            "unitPrice": 28710,
            "unitPriceSplit": {
              "price": 27342.86,
              "tax": 1367.14,
              "total": 28710,
              "taxRate": 5
            },
            "subtotal": 57420,
            "discount": 0,
            "tax": 2734.29,
            "tcs": 0,
            "total": 57420,
            "beforeTax": 54685.71
          }
        ],
        "coupons": [],
        "billing": {
          "firstName": "Ravi",
          "lastName": "Kumar",
          "email": "ravi@example.com",
          "phone": "+91 98765 43210",
          "address1": "",
          "address2": "",
          "city": "",
          "state": "",
          "postcode": "",
          "country": "IN",
          "whatsappSame": true,
          "whatsapp": null
        },
        "travellers": [
          {
            "name": "Ravi Kumar",
            "age": 34,
            "gender": "male"
          }
        ],
        "customerNote": null,
        "paymentMethod": "pay_at_office",
        "paymentMethodTitle": "Cash deposit at our office",
        "paid": false,
        "paidAt": null,
        "createdAt": "2026-12-16T14:59:26.000Z",
        "invoice": {
          "available": true,
          "number": null,
          "issuedAt": null,
          "url": "/api/store/orders/wc_order_…/invoice"
        },
        "paymentInstructions": {
          "instructions": "Pay at our office within 48 hours to confirm your booking."
        }
      }
    }
  },
  "customer.me.package.review": {
    "data": {
      "id": 15,
      "status": "pending",
      "message": "Thank you! Your review will appear after a quick check."
    }
  },
  "store.order.review": {
    "data": {
      "id": 16,
      "status": "pending",
      "message": "Thank you! Your review will appear after a quick check."
    }
  },
  "customer.me.package.cancel#preview": {
    "data": {
      "preview": {
        "canCancel": true,
        "status": "on-hold",
        "travelDate": "2027-02-14",
        "days": 60,
        "percent": 0,
        "paid": 0,
        "charge": 0,
        "refund": 0,
        "refundTo": "wallet",
        "policyText": "31+ days before travel: no charge · 16–30 days before: 25% charge · 8–15 days before: 50% charge · 4–7 days before: 75% charge · 0–3 days before: 100% charge",
        "slabs": [
          {
            "fromDays": 31,
            "percent": 0
          }
        ],
        "paidText": "₹0.00",
        "chargeText": "₹0.00",
        "refundText": "₹0.00"
      },
      "message": "Send { \"confirm\": true } to cancel."
    }
  },
  "customer.me.package.cancel": {
    "data": {
      "cancellation": {
        "canCancel": true,
        "status": "on-hold",
        "travelDate": "2027-02-14",
        "days": 60,
        "percent": 0,
        "paid": 0,
        "charge": 0,
        "refund": 0,
        "refundTo": "wallet",
        "policyText": "31+ days before travel: no charge · 16–30 days before: 25% charge · 8–15 days before: 50% charge · 4–7 days before: 75% charge · 0–3 days before: 100% charge",
        "slabs": [
          {
            "fromDays": 31,
            "percent": 0
          }
        ],
        "paidText": "₹0.00",
        "chargeText": "₹0.00",
        "refundText": "₹0.00"
      },
      "booking": {
        "number": "TQ-1038",
        "key": "wc_order_…",
        "status": "cancelled",
        "statusLabel": "Cancelled",
        "currency": "INR",
        "pricesIncludeTax": true,
        "totals": {
          "subtotal": 54685.71,
          "discount": 0,
          "tax": 2734.29,
          "tcs": 0,
          "total": 57420,
          "taxIncluded": 2734.29,
          "subtotalInclTax": 57420,
          "discountInclTax": 0,
          "refunded": 0
        },
        "taxLabel": "GST",
        "tcsLabel": "TCS",
        "payments": {
          "plan": "installments",
          "travelDate": "2027-02-14",
          "paid": 0,
          "balance": 57420,
          "dueNow": 28710,
          "overdue": 0,
          "next": {
            "label": "3rd payment — 30 days before travel",
            "dueDate": "2027-01-15",
            "amount": 14355
          },
          "installments": [
            {
              "no": 1,
              "label": "1st payment — at booking",
              "dueDate": "2026-12-16",
              "amount": 14355,
              "paid": 0,
              "status": "due"
            }
          ],
          "canPayOnline": false,
          "payUrl": "/api/store/orders/wc_order_…/pay",
          "officePayment": "Cash deposit at our office."
        },
        "wallet": {
          "key": "wlt_…",
          "balance": 0
        },
        "cancellation": {
          "by": "customer",
          "at": "2026-12-16T14:59:27.954Z",
          "days": 60,
          "percent": 0,
          "paid": 0,
          "charge": 0,
          "refund": 0,
          "refundTo": "wallet",
          "reason": "Change of plans"
        },
        "items": [
          {
            "type": "personal-package",
            "id": 6,
            "name": "Andaman Island Hopper",
            "sku": null,
            "travelDate": "2027-02-14",
            "quantity": 2,
            "unitPrice": 28710,
            "unitPriceSplit": {
              "price": 27342.86,
              "tax": 1367.14,
              "total": 28710,
              "taxRate": 5
            },
            "subtotal": 57420,
            "discount": 0,
            "tax": 2734.29,
            "tcs": 0,
            "total": 57420,
            "beforeTax": 54685.71
          }
        ],
        "coupons": [],
        "billing": {
          "firstName": "Ravi",
          "lastName": "Kumar",
          "email": "ravi@example.com",
          "phone": "+91 98765 43210",
          "address1": "",
          "address2": "",
          "city": "",
          "state": "",
          "postcode": "",
          "country": "IN",
          "whatsappSame": true,
          "whatsapp": null
        },
        "travellers": [
          {
            "name": "Ravi Kumar",
            "age": 34,
            "gender": "male"
          }
        ],
        "customerNote": null,
        "paymentMethod": "pay_at_office",
        "paymentMethodTitle": "Cash deposit at our office",
        "paid": false,
        "paidAt": null,
        "createdAt": "2026-12-16T14:59:26.000Z",
        "invoice": {
          "available": false,
          "number": null,
          "issuedAt": null,
          "url": null
        }
      }
    }
  },
  "store.order.cancel": {
    "data": {
      "cancellation": {
        "canCancel": true,
        "status": "on-hold",
        "travelDate": "2027-02-14",
        "days": 60,
        "percent": 0,
        "paid": 0,
        "charge": 0,
        "refund": 0,
        "refundTo": "wallet",
        "policyText": "31+ days before travel: no charge · 16–30 days before: 25% charge · 8–15 days before: 50% charge · 4–7 days before: 75% charge · 0–3 days before: 100% charge",
        "slabs": [
          {
            "fromDays": 31,
            "percent": 0
          }
        ],
        "paidText": "₹0.00",
        "chargeText": "₹0.00",
        "refundText": "₹0.00"
      },
      "order": {
        "number": "TQ-1040",
        "key": "wc_order_…",
        "status": "cancelled",
        "statusLabel": "Cancelled",
        "currency": "INR",
        "pricesIncludeTax": true,
        "totals": {
          "subtotal": 54685.71,
          "discount": 0,
          "tax": 2734.29,
          "tcs": 0,
          "total": 57420,
          "taxIncluded": 2734.29,
          "subtotalInclTax": 57420,
          "discountInclTax": 0,
          "refunded": 0
        },
        "taxLabel": "GST",
        "tcsLabel": "TCS",
        "payments": {
          "plan": "installments",
          "travelDate": "2027-02-14",
          "paid": 0,
          "balance": 57420,
          "dueNow": 28710,
          "overdue": 0,
          "next": {
            "label": "3rd payment — 30 days before travel",
            "dueDate": "2027-01-15",
            "amount": 14355
          },
          "installments": [
            {
              "no": 1,
              "label": "1st payment — at booking",
              "dueDate": "2026-12-16",
              "amount": 14355,
              "paid": 0,
              "status": "due"
            }
          ],
          "canPayOnline": false,
          "payUrl": "/api/store/orders/wc_order_…/pay",
          "officePayment": "Cash deposit at our office."
        },
        "wallet": {
          "key": "wlt_…",
          "balance": 0
        },
        "cancellation": {
          "by": "customer",
          "at": "2026-12-16T14:59:28.308Z",
          "days": 60,
          "percent": 0,
          "paid": 0,
          "charge": 0,
          "refund": 0,
          "refundTo": "wallet",
          "reason": "Change of plans"
        },
        "items": [
          {
            "type": "personal-package",
            "id": 6,
            "name": "Andaman Island Hopper",
            "sku": null,
            "travelDate": "2027-02-14",
            "quantity": 2,
            "unitPrice": 28710,
            "unitPriceSplit": {
              "price": 27342.86,
              "tax": 1367.14,
              "total": 28710,
              "taxRate": 5
            },
            "subtotal": 57420,
            "discount": 0,
            "tax": 2734.29,
            "tcs": 0,
            "total": 57420,
            "beforeTax": 54685.71
          }
        ],
        "coupons": [],
        "billing": {
          "firstName": "Ravi",
          "lastName": "Kumar",
          "email": "ravi@example.com",
          "phone": "+91 98765 43210",
          "address1": "",
          "address2": "",
          "city": "",
          "state": "",
          "postcode": "",
          "country": "IN",
          "whatsappSame": true,
          "whatsapp": null
        },
        "travellers": [
          {
            "name": "Ravi Kumar",
            "age": 34,
            "gender": "male"
          }
        ],
        "customerNote": null,
        "paymentMethod": "pay_at_office",
        "paymentMethodTitle": "Cash deposit at our office",
        "paid": false,
        "paidAt": null,
        "createdAt": "2026-12-16T14:59:28.000Z",
        "invoice": {
          "available": false,
          "number": null,
          "issuedAt": null,
          "url": null
        }
      }
    }
  },
  "customer.me.wallet": {
    "data": {
      "linked": true,
      "key": "wlt_…",
      "name": "TripQuickly Wallet",
      "balance": 5000,
      "currency": "INR",
      "status": "active",
      "expiring": [
        {
          "amount": 5000,
          "expiresAt": "2027-12-16T14:59:28.000Z"
        }
      ],
      "transactions": [
        {
          "id": 16,
          "type": "credit",
          "kind": "adjustment",
          "label": "Team adjustment",
          "amount": 5000,
          "balanceAfter": 5000,
          "reason": "Goodwill credit",
          "orderId": null,
          "bookingId": null,
          "expiresAt": "2027-12-16T14:59:28.000Z",
          "at": "2026-12-16T14:59:28.000Z"
        }
      ],
      "withdrawals": [],
      "rules": {
        "canWithdraw": true,
        "minWithdrawal": 100,
        "maxUsePercent": 100,
        "expiryDays": 365,
        "useForPackages": true,
        "useForHotels": true
      }
    }
  },
  "store.wallet": {
    "data": {
      "name": "TripQuickly Wallet",
      "balance": 5000,
      "currency": "INR",
      "status": "active",
      "expiring": [
        {
          "amount": 5000,
          "expiresAt": "2027-12-16T14:59:28.000Z"
        }
      ],
      "transactions": [
        {
          "id": 16,
          "type": "credit",
          "kind": "adjustment",
          "label": "Team adjustment",
          "amount": 5000,
          "balanceAfter": 5000,
          "reason": "Goodwill credit",
          "orderId": null,
          "bookingId": null,
          "expiresAt": "2027-12-16T14:59:28.000Z",
          "at": "2026-12-16T14:59:28.000Z"
        }
      ],
      "withdrawals": [],
      "rules": {
        "canWithdraw": true,
        "minWithdrawal": 100,
        "maxUsePercent": 100,
        "expiryDays": 365,
        "useForPackages": true,
        "useForHotels": true
      }
    }
  },
  "customer.me.wallet.withdraw": {
    "data": {
      "id": 2,
      "status": "requested",
      "amount": 500,
      "wallet": {
        "name": "TripQuickly Wallet",
        "balance": 4500,
        "currency": "INR",
        "status": "active",
        "expiring": [
          {
            "amount": 4500,
            "expiresAt": "2027-12-16T14:59:28.000Z"
          }
        ],
        "transactions": [
          {
            "id": 16,
            "type": "credit",
            "kind": "adjustment",
            "label": "Team adjustment",
            "amount": 5000,
            "balanceAfter": 5000,
            "reason": "Goodwill credit",
            "orderId": null,
            "bookingId": null,
            "expiresAt": "2027-12-16T14:59:28.000Z",
            "at": "2026-12-16T14:59:28.000Z"
          }
        ],
        "withdrawals": [
          {
            "id": 2,
            "amount": 500,
            "status": "requested",
            "label": "Requested",
            "method": "upi",
            "payout": {
              "upiId": "ra•••@okaxis"
            },
            "at": "2026-12-16T14:59:28.000Z",
            "paidAt": null,
            "payoutRef": null
          }
        ],
        "rules": {
          "canWithdraw": true,
          "minWithdrawal": 100,
          "maxUsePercent": 100,
          "expiryDays": 365,
          "useForPackages": true,
          "useForHotels": true
        }
      }
    }
  },
  "store.wallet.withdraw": {
    "data": {
      "id": 3,
      "status": "requested",
      "amount": 500,
      "wallet": {
        "name": "TripQuickly Wallet",
        "balance": 4000,
        "currency": "INR",
        "status": "active",
        "expiring": [
          {
            "amount": 4000,
            "expiresAt": "2027-12-16T14:59:28.000Z"
          }
        ],
        "transactions": [
          {
            "id": 16,
            "type": "credit",
            "kind": "adjustment",
            "label": "Team adjustment",
            "amount": 5000,
            "balanceAfter": 5000,
            "reason": "Goodwill credit",
            "orderId": null,
            "bookingId": null,
            "expiresAt": "2027-12-16T14:59:28.000Z",
            "at": "2026-12-16T14:59:28.000Z"
          }
        ],
        "withdrawals": [
          {
            "id": 3,
            "amount": 500,
            "status": "requested",
            "label": "Requested",
            "method": "upi",
            "payout": {
              "upiId": "ra•••@okaxis"
            },
            "at": "2026-12-16T14:59:28.000Z",
            "paidAt": null,
            "payoutRef": null
          }
        ],
        "rules": {
          "canWithdraw": true,
          "minWithdrawal": 100,
          "maxUsePercent": 100,
          "expiryDays": 365,
          "useForPackages": true,
          "useForHotels": true
        }
      }
    }
  },
  "customer.me.payments": {
    "data": [
      {
        "type": "package",
        "booking": "TQ-1037",
        "amount": 8325,
        "currency": "INR",
        "method": "razorpay",
        "status": "paid",
        "transactionId": "pay_…",
        "at": "2026-12-16T14:59:26.000Z"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 20,
        "total": 1,
        "pageCount": 1
      }
    }
  },
  "hotels.meta": {
    "data": {
      "currency": "INR",
      "pricesIncludeTax": false,
      "childFreeAge": 5,
      "maxNights": 30,
      "maxRooms": 10,
      "propertyTypes": [
        {
          "key": "hotel",
          "label": "Hotel",
          "plural": "Hotels"
        }
      ],
      "categories": [
        {
          "id": 3,
          "name": "Budget",
          "slug": "budget",
          "kind": "class",
          "parentId": null,
          "level": 1,
          "propertyType": "hotel"
        }
      ],
      "locations": [
        {
          "id": 2,
          "name": "Himachal Pradesh",
          "slug": "himachal-pradesh",
          "kind": "state",
          "parentId": 1,
          "level": 2,
          "depth": 1,
          "path": "India › Himachal Pradesh",
          "propertyType": "hotel"
        }
      ],
      "amenities": {
        "hotel": {
          "wifi": "Free Wi-Fi",
          "parking": "Free parking",
          "pool": "Swimming pool",
          "restaurant": "Restaurant",
          "bar": "Bar",
          "room_service": "24-hour room service",
          "front_desk_24h": "24-hour front desk",
          "power_backup": "Power backup",
          "lift": "Lift",
          "ac": "Air conditioning",
          "spa": "Spa",
          "gym": "Fitness centre",
          "airport_shuttle": "Airport transfer",
          "laundry": "Laundry",
          "doctor_on_call": "Doctor on call",
          "travel_desk": "Travel desk",
          "kids_play": "Kids play area",
          "banquet": "Banquet hall",
          "conference": "Conference room",
          "garden": "Garden",
          "bonfire": "Bonfire",
          "beach_access": "Beach access",
          "pet_friendly": "Pets allowed",
          "wheelchair": "Wheelchair accessible",
          "ev_charging": "EV charging",
          "cctv": "CCTV",
          "breakfast": "Breakfast available",
          "veg_only": "Pure veg kitchen"
        },
        "room": {
          "ac": "Air conditioning",
          "tv": "TV",
          "wifi": "Wi-Fi",
          "kettle": "Tea / coffee maker",
          "minibar": "Minibar",
          "safe": "In-room safe",
          "heater": "Room heater",
          "geyser": "Hot water",
          "bathtub": "Bathtub",
          "balcony": "Balcony",
          "work_desk": "Work desk",
          "wardrobe": "Wardrobe",
          "toiletries": "Toiletries",
          "hair_dryer": "Hair dryer",
          "iron": "Iron",
          "fridge": "Fridge",
          "sofa": "Sofa",
          "kitchenette": "Kitchenette",
          "private_pool": "Private pool",
          "jacuzzi": "Jacuzzi",
          "sound_proof": "Soundproof"
        }
      },
      "mealPlans": {
        "EP": "Room only (EP)",
        "CP": "Breakfast included (CP)",
        "MAP": "Breakfast + lunch or dinner (MAP)",
        "AP": "All meals (AP)",
        "AI": "All inclusive"
      },
      "roomCategories": {
        "standard": "Standard",
        "deluxe": "Deluxe",
        "super-deluxe": "Super Deluxe",
        "premium": "Premium",
        "executive": "Executive",
        "club": "Club",
        "suite": "Suite",
        "family-room": "Family Room",
        "cottage": "Cottage",
        "villa": "Villa",
        "tent": "Luxury Tent",
        "dormitory": "Dormitory"
      },
      "bedTypes": {
        "king": "King bed",
        "queen": "Queen bed",
        "double": "Double bed",
        "twin": "Twin beds",
        "single": "Single bed",
        "bunk": "Bunk beds",
        "sofa": "Sofa bed"
      },
      "roomViews": {
        "valley": "Valley view",
        "mountain": "Mountain view",
        "sea": "Sea view",
        "lake": "Lake view",
        "river": "River view",
        "garden": "Garden view",
        "pool": "Pool view",
        "city": "City view",
        "forest": "Forest view",
        "courtyard": "Courtyard view",
        "none": "No view"
      },
      "starRatings": [
        1,
        2,
        3,
        4,
        5
      ],
      "coupons": {
        "enabled": true,
        "types": {
          "percent": "Percentage discount",
          "fixed_cart": "Fixed cart discount",
          "fixed_package": "Fixed discount per traveller / guest",
          "fixed_night": "Fixed discount per room-night (hotels)"
        }
      }
    }
  },
  "hotels.search": {
    "data": [
      {
        "id": 3,
        "slug": "calangute-beach-villa",
        "name": "Calangute Beach Villa",
        "propertyType": "hotel",
        "propertyTypeLabel": "Hotel",
        "starRating": 4,
        "featured": false,
        "categories": [
          {
            "id": 16,
            "name": "Premium",
            "slug": "premium",
            "kind": "class"
          }
        ],
        "location": {
          "id": 18,
          "name": "Baga",
          "slug": "baga",
          "path": "India › Goa › Calangute › Baga"
        },
        "address": {
          "line": "Demo Road, Calangute",
          "city": "Calangute",
          "state": "Goa",
          "postcode": "403516",
          "country": "IN"
        },
        "geo": {
          "lat": 15.5439,
          "lng": 73.7553
        },
        "shortDescription": "Portuguese-style villa 200 m from the beach, with a pool and a beach shack.",
        "highlights": [
          "200 m from the beach",
          "Pool with sun-beds",
          "Live music on Saturdays"
        ],
        "coverImage": {
          "id": 22,
          "url": "/uploads/dummy/dummy-hotel3-f0744b.jpg",
          "alt": "Calangute Beach Villa (demo image)",
          "width": 1600,
          "height": 1000,
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-hotel3-f0744b.webp",
              "width": 245,
              "height": 156,
              "size": 2794,
              "mime": "image/webp",
              "ext": ".webp",
              "label": "Thumbnail",
              "srcset": false
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-hotel3-f0744b.webp",
              "width": 500,
              "height": 313,
              "size": 4960,
              "mime": "image/webp",
              "ext": ".webp",
              "label": "Small",
              "srcset": true
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-hotel3-f0744b.webp",
              "width": 750,
              "height": 469,
              "size": 7424,
              "mime": "image/webp",
              "ext": ".webp",
              "label": "Medium",
              "srcset": true
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-hotel3-f0744b.webp",
              "width": 1000,
              "height": 625,
              "size": 9478,
              "mime": "image/webp",
              "ext": ".webp",
              "label": "Large",
              "srcset": true
            }
          }
        },
        "rating": {
          "average": 4,
          "count": 1
        },
        "amenities": [
          {
            "key": "wifi",
            "label": "Free Wi-Fi"
          }
        ],
        "checkInTime": "13:00",
        "checkOutTime": "11:00",
        "fromPrice": {
          "perNight": 6615,
          "perNightSplit": {
            "price": 6300,
            "tax": 315,
            "total": 6615
          },
          "total": 13230,
          "totalSplit": {
            "price": 12600,
            "tax": 630,
            "total": 13230
          },
          "roomType": "Pool View Room",
          "ratePlan": "With breakfast",
          "currency": "INR",
          "taxesIncluded": true
        },
        "onSale": true,
        "activeSale": {
          "price": 6300,
          "startDate": "2026-12-19",
          "endDate": "2026-12-20",
          "offer": "Weekend flash sale",
          "badge": "Flash sale",
          "endsAt": "2026-12-19T23:59",
          "minNights": 1,
          "roomType": "Pool View Room",
          "ratePlan": "With breakfast",
          "regularPrice": 7000
        },
        "sales": [
          {
            "price": 6300,
            "startDate": "2026-12-19",
            "endDate": "2026-12-20",
            "status": "running",
            "offer": "Weekend flash sale"
          }
        ],
        "percentageOfSales": 10,
        "salesPriceSplit": {
          "price": 6300,
          "tax": 315,
          "total": 6615,
          "taxRate": 5
        },
        "stayPackages": [
          {
            "key": "…",
            "name": "Honeymoon package",
            "description": "Cake, flower bed decoration and a candle-light dinner",
            "price": 3500,
            "charge": "per_stay",
            "chargeLabel": "Per stay",
            "maxQuantity": 1,
            "gstPercent": 18,
            "image": {
              "id": 22,
              "url": "/uploads/dummy/dummy-hotel3-f0744b.jpg",
              "alt": "Calangute Beach Villa (demo image)",
              "width": 1600,
              "height": 1000,
              "formats": {
                "thumbnail": {
                  "url": "/uploads/dummy/formats/thumbnail_dummy-hotel3-f0744b.webp",
                  "width": 245,
                  "height": 156,
                  "size": 2794,
                  "mime": "image/webp",
                  "ext": ".webp",
                  "label": "Thumbnail",
                  "srcset": false
                },
                "small": {
                  "url": "/uploads/dummy/formats/small_dummy-hotel3-f0744b.webp",
                  "width": 500,
                  "height": 313,
                  "size": 4960,
                  "mime": "image/webp",
                  "ext": ".webp",
                  "label": "Small",
                  "srcset": true
                },
                "medium": {
                  "url": "/uploads/dummy/formats/medium_dummy-hotel3-f0744b.webp",
                  "width": 750,
                  "height": 469,
                  "size": 7424,
                  "mime": "image/webp",
                  "ext": ".webp",
                  "label": "Medium",
                  "srcset": true
                },
                "large": {
                  "url": "/uploads/dummy/formats/large_dummy-hotel3-f0744b.webp",
                  "width": 1000,
                  "height": 625,
                  "size": 9478,
                  "mime": "image/webp",
                  "ext": ".webp",
                  "label": "Large",
                  "srcset": true
                }
              }
            }
          }
        ]
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 10,
        "total": 6,
        "pageCount": 1
      },
      "dates": {
        "checkIn": "2027-01-30",
        "checkOut": "2027-02-01",
        "nights": 2
      }
    }
  },
  "hotels.detail": {
    "data": {
      "id": 4,
      "slug": "tea-garden-homestay",
      "name": "Tea Garden Homestay",
      "propertyType": "hotel",
      "propertyTypeLabel": "Hotel",
      "starRating": 3,
      "featured": false,
      "categories": [
        {
          "id": 18,
          "name": "Standard",
          "slug": "standard",
          "kind": "class"
        }
      ],
      "location": {
        "id": 19,
        "name": "Munnar",
        "slug": "munnar",
        "path": "India › Kerala › Munnar"
      },
      "address": {
        "line": "Demo Road, Munnar",
        "city": "Munnar",
        "state": "Kerala",
        "postcode": "685612",
        "country": "IN"
      },
      "geo": {
        "lat": 10.0889,
        "lng": 77.0595
      },
      "shortDescription": "A family-run homestay inside a working tea estate, with home-cooked Kerala meals.",
      "highlights": [
        "Tea-estate walk with the owner",
        "Home-cooked Kerala meals",
        "Bird watching"
      ],
      "coverImage": {
        "id": 23,
        "url": "/uploads/dummy/dummy-hotel4-0d550a.jpg",
        "alt": "Tea Garden Homestay (demo image)",
        "width": 1600,
        "height": 1000,
        "formats": {
          "thumbnail": {
            "url": "/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
            "width": 245,
            "height": 156,
            "size": 2384,
            "mime": "image/webp",
            "ext": ".webp",
            "label": "Thumbnail",
            "srcset": false
          },
          "small": {
            "url": "/uploads/dummy/formats/small_dummy-hotel4-0d550a.webp",
            "width": 500,
            "height": 313,
            "size": 4392,
            "mime": "image/webp",
            "ext": ".webp",
            "label": "Small",
            "srcset": true
          },
          "medium": {
            "url": "/uploads/dummy/formats/medium_dummy-hotel4-0d550a.webp",
            "width": 750,
            "height": 469,
            "size": 6454,
            "mime": "image/webp",
            "ext": ".webp",
            "label": "Medium",
            "srcset": true
          },
          "large": {
            "url": "/uploads/dummy/formats/large_dummy-hotel4-0d550a.webp",
            "width": 1000,
            "height": 625,
            "size": 8418,
            "mime": "image/webp",
            "ext": ".webp",
            "label": "Large",
            "srcset": true
          }
        }
      },
      "rating": null,
      "amenities": [
        {
          "key": "wifi",
          "label": "Free Wi-Fi"
        }
      ],
      "checkInTime": "13:00",
      "checkOutTime": "11:00",
      "fromPrice": {
        "perNight": 2800,
        "perNightSplit": {
          "price": 2800,
          "tax": 140,
          "total": 2940,
          "taxRate": 5
        },
        "currency": "INR",
        "taxesIncluded": false
      },
      "onSale": false,
      "activeSale": null,
      "sales": [],
      "percentageOfSales": null,
      "salesPriceSplit": null,
      "stayPackages": [
        {
          "key": "…",
          "name": "Honeymoon package",
          "description": "Cake, flower bed decoration and a candle-light dinner",
          "price": 3500,
          "charge": "per_stay",
          "chargeLabel": "Per stay",
          "maxQuantity": 1,
          "gstPercent": 18,
          "image": {
            "id": 23,
            "url": "/uploads/dummy/dummy-hotel4-0d550a.jpg",
            "alt": "Tea Garden Homestay (demo image)",
            "width": 1600,
            "height": 1000,
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
                "width": 245,
                "height": 156,
                "size": 2384,
                "mime": "image/webp",
                "ext": ".webp",
                "label": "Thumbnail",
                "srcset": false
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-hotel4-0d550a.webp",
                "width": 500,
                "height": 313,
                "size": 4392,
                "mime": "image/webp",
                "ext": ".webp",
                "label": "Small",
                "srcset": true
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-hotel4-0d550a.webp",
                "width": 750,
                "height": 469,
                "size": 6454,
                "mime": "image/webp",
                "ext": ".webp",
                "label": "Medium",
                "srcset": true
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-hotel4-0d550a.webp",
                "width": 1000,
                "height": 625,
                "size": 8418,
                "mime": "image/webp",
                "ext": ".webp",
                "label": "Large",
                "srcset": true
              }
            }
          }
        }
      ],
      "entryId": 4,
      "details": {
        "id": 4,
        "name": "Tea Garden Homestay",
        "slug": "tea-garden-homestay",
        "star_rating": 3,
        "categories": [
          {
            "id": 2,
            "name": "Standard",
            "slug": "standard",
            "kind": "Hotel class",
            "level": 1,
            "full_path": "Standard",
            "sort_order": 20,
            "short_description": "Hotel class: Standard.",
            "description": "Hotel class: Standard.",
            "status": "published",
            "publishedAt": "2026-12-12T13:17:39.000Z",
            "isFeatured": false,
            "createdAt": "2026-12-12T13:17:39.000Z",
            "updatedAt": "2026-12-12T13:17:39.000Z"
          }
        ],
        "hotel_location": {
          "id": 17,
          "name": "Munnar",
          "slug": "munnar",
          "kind": "City",
          "level": 3,
          "full_path": "India › Kerala › Munnar",
          "sort_order": 0,
          "short_description": "Hotels in Munnar.",
          "description": null,
          "status": "published",
          "publishedAt": "2026-12-12T13:17:41.000Z",
          "isFeatured": false,
          "createdAt": "2026-12-12T13:17:41.000Z",
          "updatedAt": "2026-12-12T13:17:41.000Z"
        },
        "short_description": "A family-run homestay inside a working tea estate, with home-cooked Kerala meals.",
        "description": "<p>A family-run homestay inside a working tea estate, with home-cooked Kerala meals.</p><p>Tea-estate walk with the owner · Home-cooked Kerala meals · Bird…",
        "cover_image": {
          "id": 23,
          "name": "hotel4.jpg",
          "alternativeText": "Tea Garden Homestay (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 39269,
          "url": "/uploads/dummy/dummy-hotel4-0d550a.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:35.000Z",
          "updatedAt": "2026-12-12T13:17:35.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-hotel4-0d550a.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
              "width": 245,
              "height": 156,
              "size": 2384,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-hotel4-0d550a.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel4-0d550a.webp",
              "width": 500,
              "height": 313,
              "size": 4392,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-hotel4-0d550a.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-hotel4-0d550a.webp",
              "width": 750,
              "height": 469,
              "size": 6454,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-hotel4-0d550a.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-hotel4-0d550a.webp",
              "width": 1000,
              "height": 625,
              "size": 8418,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel4-0d550a.webp 500w,…",
          "focalPoint": null
        },
        "gallery": [
          {
            "id": 23,
            "name": "hotel4.jpg",
            "alternativeText": "Tea Garden Homestay (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 39269,
            "url": "/uploads/dummy/dummy-hotel4-0d550a.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:35.000Z",
            "updatedAt": "2026-12-12T13:17:35.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-hotel4-0d550a.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
                "width": 245,
                "height": 156,
                "size": 2384,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-hotel4-0d550a.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel4-0d550a.webp",
                "width": 500,
                "height": 313,
                "size": 4392,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-hotel4-0d550a.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-hotel4-0d550a.webp",
                "width": 750,
                "height": 469,
                "size": 6454,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-hotel4-0d550a.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-hotel4-0d550a.webp",
                "width": 1000,
                "height": 625,
                "size": 8418,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel4-0d550a.webp 500w,…",
            "focalPoint": null
          }
        ],
        "rooms": [
          {
            "name": "Garden Room",
            "category": "Standard",
            "bed_type": "Double bed",
            "beds": 1,
            "view": "Garden view",
            "size_sqft": null,
            "description": "Garden Room with garden view.",
            "smoking": false,
            "active": true,
            "inventory": {
              "total_rooms": 6,
              "room_numbers": null,
              "base_occupancy": 2,
              "max_adults": 3,
              "max_children": 2,
              "max_occupancy": 4,
              "extra_adult_price": 1200,
              "extra_child_price": 600,
              "overbook_limit": null
            },
            "media": {
              "photos": [
                {
                  "id": 29,
                  "name": "room.jpg",
                  "alternativeText": "Deluxe Room (demo image)",
                  "caption": null,
                  "width": 1600,
                  "height": 1000,
                  "mime": "image/jpeg",
                  "ext": ".jpg",
                  "size": 27554,
                  "url": "/uploads/dummy/dummy-room-01e570.jpg",
                  "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                  "folderId": null,
                  "kind": "image",
                  "createdAt": "2026-12-12T13:17:36.000Z",
                  "updatedAt": "2026-12-12T13:17:36.000Z",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-room-01e570.jpg",
                  "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                  "formats": {
                    "thumbnail": {
                      "url": "/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                      "width": 245,
                      "height": 156,
                      "size": 1110,
                      "mime": "image/webp",
                      "label": "Thumbnail"
                    },
                    "small": {
                      "url": "/uploads/dummy/formats/small_dummy-room-01e570.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-room-01e570.webp",
                      "width": 500,
                      "height": 313,
                      "size": 2190,
                      "mime": "image/webp",
                      "label": "Small"
                    },
                    "medium": {
                      "url": "/uploads/dummy/formats/medium_dummy-room-01e570.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-room-01e570.webp",
                      "width": 750,
                      "height": 469,
                      "size": 3544,
                      "mime": "image/webp",
                      "label": "Medium"
                    },
                    "large": {
                      "url": "/uploads/dummy/formats/large_dummy-room-01e570.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-room-01e570.webp",
                      "width": 1000,
                      "height": 625,
                      "size": 4852,
                      "mime": "image/webp",
                      "label": "Large"
                    }
                  },
                  "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-room-01e570.webp 500w, https://cms.example.com/uploads/dummy/formats/medium_dummy-room-01e570.webp…",
                  "focalPoint": null
                }
              ],
              "amenities": [
                "Air conditioning",
                "TV",
                "Wi-Fi",
                "Tea / coffee maker",
                "Hot water"
              ]
            },
            "rate_plans": [
              {
                "name": "Room only",
                "meal_plan": "Room only (EP)",
                "ac_type": "AC",
                "base_rate": 2800,
                "weekend_rate": 3300,
                "weekend_days": [
                  "Fri",
                  "Sat"
                ],
                "date_prices": [],
                "payment": "Pay at the hotel (no prepayment)",
                "deposit_percent": null,
                "refundable": true,
                "free_cancel_days": 2,
                "cancel_fee_percent": 100,
                "min_stay": 1,
                "max_stay": null,
                "min_advance_days": 0,
                "max_advance_days": null,
                "active": true,
                "rate_plan_id": 13
              }
            ],
            "room_id": 7
          }
        ],
        "location": {
          "address": "Demo Road, Munnar",
          "landmark": "Near Eravikulam National Park",
          "city": "Munnar",
          "state": "Kerala",
          "postcode": "685612",
          "country": "IN",
          "latitude": 10.0889,
          "longitude": 77.0595,
          "map_url": null
        },
        "contact": {
          "phone": "+91 90000 01004",
          "whatsapp": "+91 90000 01004",
          "email": "stay.munnar@example.com",
          "website": "https://tripquickly.example",
          "gstin": null
        },
        "policies": {
          "check_in_time": "13:00:00",
          "check_out_time": "11:00:00",
          "child_max_age": 12,
          "cancellation_policy": "Free cancellation up to 2 days before check-in.",
          "children_policy": "Children under 6 stay free with existing beds.",
          "id_proof": "Government photo ID for every adult.",
          "pets_policy": "Pets are not allowed.",
          "other_rules": null,
          "couple_friendly": true,
          "local_id_allowed": false,
          "smoking_allowed": false
        },
        "amenities": {
          "hotel_amenities": [
            "Free Wi-Fi",
            "Free parking",
            "Power backup"
          ],
          "other_amenities": "Bonfire on request · Travel desk"
        },
        "highlights": [
          {
            "text": "Tea-estate walk with the owner"
          }
        ],
        "nearby": [
          {
            "name": "Eravikulam National Park",
            "type": "Attraction",
            "distance_km": 13
          }
        ],
        "seo": {
          "meta_title": "Tea Garden Homestay | Trip Quickly",
          "meta_description": "A family-run homestay inside a working tea estate, with home-cooked Kerala meals.",
          "keywords": null,
          "canonical_url": null,
          "og_image": {
            "id": 23,
            "name": "hotel4.jpg",
            "alternativeText": "Tea Garden Homestay (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 39269,
            "url": "/uploads/dummy/dummy-hotel4-0d550a.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:35.000Z",
            "updatedAt": "2026-12-12T13:17:35.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-hotel4-0d550a.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
                "width": 245,
                "height": 156,
                "size": 2384,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-hotel4-0d550a.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel4-0d550a.webp",
                "width": 500,
                "height": 313,
                "size": 4392,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-hotel4-0d550a.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-hotel4-0d550a.webp",
                "width": 750,
                "height": 469,
                "size": 6454,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-hotel4-0d550a.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-hotel4-0d550a.webp",
                "width": 1000,
                "height": 625,
                "size": 8418,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel4-0d550a.webp 500w,…",
            "focalPoint": null
          },
          "no_index": false
        },
        "stay_packages": [
          {
            "name": "Honeymoon package",
            "description": "Cake, flower bed decoration and a candle-light dinner",
            "price": 3500,
            "charge": "Per stay",
            "max_quantity": 1,
            "gst_percent": 18,
            "image": {
              "id": 23,
              "name": "hotel4.jpg",
              "alternativeText": "Tea Garden Homestay (demo image)",
              "caption": null,
              "width": 1600,
              "height": 1000,
              "mime": "image/jpeg",
              "ext": ".jpg",
              "size": 39269,
              "url": "/uploads/dummy/dummy-hotel4-0d550a.jpg",
              "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
              "folderId": null,
              "kind": "image",
              "createdAt": "2026-12-12T13:17:35.000Z",
              "updatedAt": "2026-12-12T13:17:35.000Z",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-hotel4-0d550a.jpg",
              "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
              "formats": {
                "thumbnail": {
                  "url": "/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
                  "width": 245,
                  "height": 156,
                  "size": 2384,
                  "mime": "image/webp",
                  "label": "Thumbnail"
                },
                "small": {
                  "url": "/uploads/dummy/formats/small_dummy-hotel4-0d550a.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel4-0d550a.webp",
                  "width": 500,
                  "height": 313,
                  "size": 4392,
                  "mime": "image/webp",
                  "label": "Small"
                },
                "medium": {
                  "url": "/uploads/dummy/formats/medium_dummy-hotel4-0d550a.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-hotel4-0d550a.webp",
                  "width": 750,
                  "height": 469,
                  "size": 6454,
                  "mime": "image/webp",
                  "label": "Medium"
                },
                "large": {
                  "url": "/uploads/dummy/formats/large_dummy-hotel4-0d550a.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-hotel4-0d550a.webp",
                  "width": 1000,
                  "height": 625,
                  "size": 8418,
                  "mime": "image/webp",
                  "label": "Large"
                }
              },
              "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel4-0d550a.webp 500w,…",
              "focalPoint": null
            },
            "active": true
          }
        ],
        "author": {
          "id": 3,
          "firstname": "Diya",
          "lastname": "Kapoor",
          "username": null
        },
        "status": "published",
        "publishedAt": "2026-12-12T13:17:42.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:42.000Z",
        "updatedAt": "2026-12-12T13:17:42.000Z"
      },
      "description": "<p>A family-run homestay inside a working tea estate, with home-cooked Kerala meals.</p><p>Tea-estate walk with the owner · Home-cooked Kerala meals · Bird…",
      "gallery": [
        {
          "id": 23,
          "url": "/uploads/dummy/dummy-hotel4-0d550a.jpg",
          "alt": "Tea Garden Homestay (demo image)",
          "width": 1600,
          "height": 1000,
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-hotel4-0d550a.webp",
              "width": 245,
              "height": 156,
              "size": 2384,
              "mime": "image/webp",
              "ext": ".webp",
              "label": "Thumbnail",
              "srcset": false
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-hotel4-0d550a.webp",
              "width": 500,
              "height": 313,
              "size": 4392,
              "mime": "image/webp",
              "ext": ".webp",
              "label": "Small",
              "srcset": true
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-hotel4-0d550a.webp",
              "width": 750,
              "height": 469,
              "size": 6454,
              "mime": "image/webp",
              "ext": ".webp",
              "label": "Medium",
              "srcset": true
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-hotel4-0d550a.webp",
              "width": 1000,
              "height": 625,
              "size": 8418,
              "mime": "image/webp",
              "ext": ".webp",
              "label": "Large",
              "srcset": true
            }
          }
        }
      ],
      "contact": {
        "phone": "+91 90000 01004",
        "email": "stay.munnar@example.com"
      },
      "policies": {
        "cancellation": "Free cancellation up to 2 days before check-in.",
        "children": "Children under 6 stay free with existing beds.",
        "pets": "Pets are not allowed.",
        "idProof": "Government photo ID for every adult.",
        "other": null,
        "coupleFriendly": true,
        "smokingAllowed": false,
        "localIdAllowed": false,
        "childMaxAge": 12,
        "childFreeAge": 5
      },
      "rooms": [
        {
          "id": 7,
          "name": "Garden Room",
          "category": "standard",
          "categoryLabel": "Standard",
          "description": "Garden Room with garden view.",
          "bed": {
            "type": "double",
            "label": "Double bed",
            "count": 1
          },
          "sizeSqft": null,
          "view": "garden",
          "viewLabel": "Garden view",
          "occupancy": {
            "base": 2,
            "maxAdults": 3,
            "maxChildren": 2,
            "max": 4
          },
          "extraAdultPrice": 1200,
          "extraChildPrice": 600,
          "smoking": false,
          "amenities": [
            {
              "key": "ac",
              "label": "Air conditioning"
            }
          ],
          "images": [
            {
              "id": 29,
              "url": "/uploads/dummy/dummy-room-01e570.jpg",
              "alt": "Deluxe Room (demo image)",
              "width": 1600,
              "height": 1000,
              "formats": {
                "thumbnail": {
                  "url": "/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                  "width": 245,
                  "height": 156,
                  "size": 1110,
                  "mime": "image/webp",
                  "ext": ".webp",
                  "label": "Thumbnail",
                  "srcset": false
                },
                "small": {
                  "url": "/uploads/dummy/formats/small_dummy-room-01e570.webp",
                  "width": 500,
                  "height": 313,
                  "size": 2190,
                  "mime": "image/webp",
                  "ext": ".webp",
                  "label": "Small",
                  "srcset": true
                },
                "medium": {
                  "url": "/uploads/dummy/formats/medium_dummy-room-01e570.webp",
                  "width": 750,
                  "height": 469,
                  "size": 3544,
                  "mime": "image/webp",
                  "ext": ".webp",
                  "label": "Medium",
                  "srcset": true
                },
                "large": {
                  "url": "/uploads/dummy/formats/large_dummy-room-01e570.webp",
                  "width": 1000,
                  "height": 625,
                  "size": 4852,
                  "mime": "image/webp",
                  "ext": ".webp",
                  "label": "Large",
                  "srcset": true
                }
              }
            }
          ],
          "roomsLeft": 6,
          "offers": [
            {
              "ratePlanId": 13,
              "name": "Room only",
              "mealPlan": "EP",
              "mealPlanLabel": "Room only (EP)",
              "acType": "ac",
              "acTypeLabel": "AC",
              "refundable": true,
              "freeCancelDays": 2,
              "payment": "at_hotel",
              "paymentLabel": "Pay at the hotel (no prepayment)",
              "depositPercent": null,
              "minStay": 1,
              "fromPerNight": 2800,
              "available": true,
              "reasons": [],
              "offer": null,
              "savings": 0,
              "festival": null,
              "total": 6405,
              "totalSplit": {
                "price": 6100,
                "tax": 305,
                "total": 6405
              },
              "perNight": 3202.5,
              "perNightSplit": {
                "price": 3050,
                "tax": 152.5,
                "total": 3202.5
              },
              "taxes": 305,
              "payNow": 0,
              "cancellationPolicy": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…",
              "freeCancellationUntil": "2027-01-29"
            }
          ]
        }
      ],
      "dates": {
        "checkIn": "2027-01-30",
        "checkOut": "2027-02-01",
        "nights": 2,
        "adults": 2,
        "children": 0
      },
      "reviews": [],
      "reviewSummary": {
        "count": 0,
        "average": null,
        "stars": {
          "1": 0,
          "2": 0,
          "3": 0,
          "4": 0,
          "5": 0
        },
        "parts": []
      }
    }
  },
  "hotels.availability": {
    "data": {
      "hotel": {
        "id": 4,
        "slug": "tea-garden-homestay",
        "name": "Tea Garden Homestay"
      },
      "dates": {
        "checkIn": "2027-01-30",
        "checkOut": "2027-02-01",
        "nights": 2,
        "adults": 2,
        "children": 0
      },
      "rooms": [
        {
          "id": 7,
          "name": "Garden Room",
          "roomsLeft": 6,
          "occupancy": {
            "base": 2,
            "maxAdults": 3,
            "maxChildren": 2,
            "max": 4
          },
          "offers": [
            {
              "ratePlanId": 13,
              "name": "Room only",
              "mealPlan": "EP",
              "mealPlanLabel": "Room only (EP)",
              "acType": "ac",
              "acTypeLabel": "AC",
              "refundable": true,
              "freeCancelDays": 2,
              "payment": "at_hotel",
              "paymentLabel": "Pay at the hotel (no prepayment)",
              "depositPercent": null,
              "minStay": 1,
              "fromPerNight": 2800,
              "available": true,
              "reasons": [],
              "offer": null,
              "savings": 0,
              "festival": null,
              "total": 6405,
              "totalSplit": {
                "price": 6100,
                "tax": 305,
                "total": 6405
              },
              "perNight": 3202.5,
              "perNightSplit": {
                "price": 3050,
                "tax": 152.5,
                "total": 3202.5
              },
              "taxes": 305,
              "payNow": 0,
              "cancellationPolicy": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…",
              "freeCancellationUntil": "2027-01-29"
            }
          ]
        }
      ]
    }
  },
  "hotels.offers": {
    "data": [
      {
        "id": 1,
        "kind": "festival",
        "name": "Christmas & New Year (demo)",
        "badge": "Festive",
        "allHotels": true,
        "roomTypeIds": [],
        "ratePlanIds": [],
        "roomCategories": [],
        "mealPlans": [],
        "status": "upcoming",
        "stayFrom": "2027-01-06",
        "stayTo": "2027-01-21",
        "weekdays": [],
        "change": {
          "mode": "increase_percent",
          "value": 15
        }
      }
    ],
    "meta": {
      "now": "2026-12-16T14:59:30.162Z",
      "timezone": "Asia/Kolkata"
    }
  },
  "hotels.quote": {
    "data": {
      "ok": true,
      "errors": {},
      "hotel": {
        "id": 4,
        "name": "Tea Garden Homestay",
        "slug": "tea-garden-homestay",
        "checkInTime": "13:00",
        "checkOutTime": "11:00"
      },
      "checkIn": "2027-01-30",
      "checkOut": "2027-02-01",
      "nights": 2,
      "currency": "INR",
      "pricesIncludeTax": false,
      "rooms": [
        {
          "roomTypeId": 7,
          "roomType": "Garden Room",
          "ratePlanId": 14,
          "ratePlan": "With breakfast",
          "mealPlan": "CP",
          "adults": 2,
          "children": 0,
          "nightly": [
            {
              "date": "2027-01-30",
              "regularRate": 3300,
              "rate": 3300,
              "extraGuests": 0,
              "total": 3300,
              "totalSplit": {
                "price": 3300,
                "tax": 165,
                "total": 3465,
                "taxRate": 5
              },
              "festival": null,
              "offer": null,
              "priceChange": null
            }
          ],
          "priceChange": null,
          "offer": null,
          "subtotal": 6600,
          "discount": 0,
          "tax": 330,
          "total": 6930,
          "beforeTax": 6600,
          "payNow": 6930,
          "errors": []
        }
      ],
      "coupon": null,
      "totals": {
        "subtotal": 6600,
        "discount": 0,
        "tax": 330,
        "total": 6930,
        "rooms": 6600,
        "extras": 0,
        "taxIncluded": 0,
        "subtotalInclTax": 6600,
        "discountInclTax": 0
      },
      "taxes": [
        {
          "label": "GST 5%",
          "rate": 5,
          "amount": 330
        }
      ],
      "payNow": 6930,
      "payAtHotel": 0,
      "payMode": "online",
      "payModes": [
        {
          "id": "online",
          "label": "Pay online now (Razorpay)"
        }
      ],
      "savings": 0,
      "notices": [],
      "cancellationPolicy": {
        "refundable": true,
        "slabs": [
          {
            "fromDays": 1,
            "percent": 0
          }
        ],
        "freeCancellationUntil": "2027-01-29",
        "refundTo": "wallet",
        "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
      },
      "stayPackages": [],
      "availableStayPackages": [
        {
          "key": "…",
          "name": "Honeymoon package",
          "description": "Cake, flower bed decoration and a candle-light dinner",
          "price": 3500,
          "priceSplit": {
            "price": 3500,
            "tax": 630,
            "total": 4130,
            "taxRate": 18
          },
          "charge": "per_stay",
          "chargeLabel": "Per stay",
          "maxQuantity": 1
        }
      ],
      "paymentMethods": [
        {
          "id": "razorpay",
          "title": "Razorpay"
        }
      ]
    }
  },
  "hotels.book": {
    "data": {
      "booking": {
        "number": "HB-1036",
        "key": "hb_…",
        "status": "pending",
        "statusLabel": "Pending",
        "paymentStatus": "unpaid",
        "hotel": {
          "id": 4,
          "name": "Tea Garden Homestay",
          "propertyType": "hotel",
          "propertyTypeLabel": "Hotel"
        },
        "checkIn": "2027-01-30",
        "checkOut": "2027-02-01",
        "nights": 2,
        "adults": 2,
        "children": 0,
        "guest": {
          "name": "Ravi Kumar",
          "email": "ravi@example.com",
          "phone": "+91 98765 43210",
          "whatsappSame": true,
          "whatsapp": null
        },
        "guests": [
          {
            "name": "Ravi Kumar",
            "age": 34
          }
        ],
        "specialRequests": null,
        "arrivalTime": null,
        "rooms": [
          {
            "roomType": "Garden Room",
            "ratePlan": "With breakfast",
            "mealPlan": "CP",
            "adults": 2,
            "children": 0,
            "total": 6930,
            "tax": 330,
            "beforeTax": 6600,
            "roomNumber": null
          }
        ],
        "currency": "INR",
        "subtotal": 6600,
        "discount": 0,
        "tax": 330,
        "total": 6930,
        "taxIncluded": 0,
        "subtotalInclTax": 6600,
        "discountInclTax": 0,
        "amountPaid": 0,
        "refunded": 0,
        "balance": 6930,
        "payNow": 6930,
        "paymentMethod": "Razorpay",
        "cancellation": {
          "canCancel": true,
          "days": 45,
          "percent": 0,
          "paid": 0,
          "fee": 0,
          "refund": 0,
          "due": 0,
          "refundTo": "wallet",
          "policy": {
            "refundable": true,
            "slabs": [
              {
                "fromDays": 1,
                "percent": 0
              }
            ],
            "freeCancellationUntil": "2027-01-29",
            "refundTo": "wallet",
            "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
          },
          "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
        },
        "createdAt": "2026-12-16T14:59:30.261Z",
        "payOnline": {
          "canPay": false,
          "balance": 6930,
          "url": null,
          "message": "Please finish the payment started when you booked."
        },
        "invoice": {
          "available": false,
          "number": null,
          "issuedAt": null,
          "url": null
        },
        "wallet": {
          "key": "wlt_…",
          "balance": 4000
        }
      },
      "payment": {
        "method": "razorpay",
        "required": true,
        "amount": 6930,
        "razorpay": {
          "keyId": "rzp_test_…",
          "orderId": "order_…",
          "amount": 693000,
          "currency": "INR",
          "name": "Trip Quickly",
          "description": "Tea Garden Homestay · HB-1036",
          "prefill": {
            "name": "Ravi Kumar",
            "email": "ravi@example.com",
            "contact": "+919876543210"
          }
        }
      }
    }
  },
  "hotels.booking.verify": {
    "data": {
      "number": "HB-1036",
      "key": "hb_…",
      "status": "confirmed",
      "statusLabel": "Confirmed",
      "paymentStatus": "paid",
      "hotel": {
        "id": 4,
        "name": "Tea Garden Homestay",
        "propertyType": "hotel",
        "propertyTypeLabel": "Hotel"
      },
      "checkIn": "2027-01-30",
      "checkOut": "2027-02-01",
      "nights": 2,
      "adults": 2,
      "children": 0,
      "guest": {
        "name": "Ravi Kumar",
        "email": "ravi@example.com",
        "phone": "+91 98765 43210",
        "whatsappSame": true,
        "whatsapp": null
      },
      "guests": [
        {
          "name": "Ravi Kumar",
          "age": 34
        }
      ],
      "specialRequests": null,
      "arrivalTime": null,
      "rooms": [
        {
          "roomType": "Garden Room",
          "ratePlan": "With breakfast",
          "mealPlan": "CP",
          "adults": 2,
          "children": 0,
          "total": 6930,
          "tax": 330,
          "beforeTax": 6600,
          "roomNumber": null
        }
      ],
      "currency": "INR",
      "subtotal": 6600,
      "discount": 0,
      "tax": 330,
      "total": 6930,
      "taxIncluded": 0,
      "subtotalInclTax": 6600,
      "discountInclTax": 0,
      "amountPaid": 6930,
      "refunded": 0,
      "balance": 0,
      "payNow": 6930,
      "paymentMethod": "Razorpay",
      "cancellation": {
        "canCancel": true,
        "days": 45,
        "percent": 0,
        "paid": 6930,
        "fee": 0,
        "refund": 6930,
        "due": 0,
        "refundTo": "wallet",
        "policy": {
          "refundable": true,
          "slabs": [
            {
              "fromDays": 1,
              "percent": 0
            }
          ],
          "freeCancellationUntil": "2027-01-29",
          "refundTo": "wallet",
          "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
        },
        "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
      },
      "createdAt": "2026-12-16T14:59:30.000Z",
      "payOnline": {
        "canPay": false,
        "balance": 0,
        "url": null,
        "message": "Nothing is due on this booking."
      },
      "invoice": {
        "available": true,
        "number": null,
        "issuedAt": null,
        "url": "/api/hotels/bookings/hb_…/invoice"
      },
      "wallet": {
        "key": "wlt_…",
        "balance": 4000
      }
    }
  },
  "hotels.booking": {
    "data": {
      "number": "HB-1036",
      "key": "hb_…",
      "status": "confirmed",
      "statusLabel": "Confirmed",
      "paymentStatus": "paid",
      "hotel": {
        "id": 4,
        "name": "Tea Garden Homestay",
        "propertyType": "hotel",
        "propertyTypeLabel": "Hotel"
      },
      "checkIn": "2027-01-30",
      "checkOut": "2027-02-01",
      "nights": 2,
      "adults": 2,
      "children": 0,
      "guest": {
        "name": "Ravi Kumar",
        "email": "ravi@example.com",
        "phone": "+91 98765 43210",
        "whatsappSame": true,
        "whatsapp": null
      },
      "guests": [
        {
          "name": "Ravi Kumar",
          "age": 34
        }
      ],
      "specialRequests": null,
      "arrivalTime": null,
      "rooms": [
        {
          "roomType": "Garden Room",
          "ratePlan": "With breakfast",
          "mealPlan": "CP",
          "adults": 2,
          "children": 0,
          "total": 6930,
          "tax": 330,
          "beforeTax": 6600,
          "roomNumber": null
        }
      ],
      "currency": "INR",
      "subtotal": 6600,
      "discount": 0,
      "tax": 330,
      "total": 6930,
      "taxIncluded": 0,
      "subtotalInclTax": 6600,
      "discountInclTax": 0,
      "amountPaid": 6930,
      "refunded": 0,
      "balance": 0,
      "payNow": 6930,
      "paymentMethod": "Razorpay",
      "cancellation": {
        "canCancel": true,
        "days": 45,
        "percent": 0,
        "paid": 6930,
        "fee": 0,
        "refund": 6930,
        "due": 0,
        "refundTo": "wallet",
        "policy": {
          "refundable": true,
          "slabs": [
            {
              "fromDays": 1,
              "percent": 0
            }
          ],
          "freeCancellationUntil": "2027-01-29",
          "refundTo": "wallet",
          "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
        },
        "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
      },
      "createdAt": "2026-12-16T14:59:30.000Z",
      "payOnline": {
        "canPay": false,
        "balance": 0,
        "url": null,
        "message": "Nothing is due on this booking."
      },
      "invoice": {
        "available": true,
        "number": null,
        "issuedAt": null,
        "url": "/api/hotels/bookings/hb_…/invoice"
      },
      "wallet": {
        "key": "wlt_…",
        "balance": 4000
      }
    }
  },
  "hotels.booking.pay": {
    "data": {
      "payment": {
        "provider": "razorpay",
        "keyId": "rzp_test_…",
        "razorpayOrderId": "order_…",
        "amount": 640500,
        "currency": "INR",
        "name": "Trip Quickly",
        "description": "Tea Garden Homestay · HB-1037 · balance",
        "prefill": {
          "name": "Ravi Kumar",
          "email": "ravi@example.com",
          "contact": "+91 98765 43210"
        },
        "verifyUrl": "/api/hotels/bookings/hb_…/razorpay/verify"
      },
      "booking": {
        "number": "HB-1037",
        "key": "hb_…",
        "status": "confirmed",
        "statusLabel": "Confirmed",
        "paymentStatus": "unpaid",
        "hotel": {
          "id": 4,
          "name": "Tea Garden Homestay",
          "propertyType": "hotel",
          "propertyTypeLabel": "Hotel"
        },
        "checkIn": "2027-02-04",
        "checkOut": "2027-02-06",
        "nights": 2,
        "adults": 2,
        "children": 0,
        "guest": {
          "name": "Ravi Kumar",
          "email": "ravi@example.com",
          "phone": "+91 98765 43210",
          "whatsappSame": true,
          "whatsapp": null
        },
        "guests": [
          {
            "name": "Ravi Kumar",
            "age": 34
          }
        ],
        "specialRequests": null,
        "arrivalTime": null,
        "rooms": [
          {
            "roomType": "Garden Room",
            "ratePlan": "Room only",
            "mealPlan": "EP",
            "adults": 2,
            "children": 0,
            "total": 6405,
            "tax": 305,
            "beforeTax": 6100,
            "roomNumber": null
          }
        ],
        "currency": "INR",
        "subtotal": 6100,
        "discount": 0,
        "tax": 305,
        "total": 6405,
        "taxIncluded": 0,
        "subtotalInclTax": 6100,
        "discountInclTax": 0,
        "amountPaid": 0,
        "refunded": 0,
        "balance": 6405,
        "payNow": 0,
        "paymentMethod": "Pay at the hotel",
        "cancellation": {
          "canCancel": true,
          "days": 50,
          "percent": 0,
          "paid": 0,
          "fee": 0,
          "refund": 0,
          "due": 0,
          "refundTo": "wallet",
          "policy": {
            "refundable": true,
            "slabs": [
              {
                "fromDays": 1,
                "percent": 0
              }
            ],
            "freeCancellationUntil": "2027-02-03",
            "refundTo": "wallet",
            "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
          },
          "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
        },
        "createdAt": "2026-12-16T14:59:30.000Z",
        "payOnline": {
          "canPay": true,
          "balance": 6405,
          "url": "/api/hotels/bookings/hb_…/pay",
          "message": null
        },
        "invoice": {
          "available": true,
          "number": null,
          "issuedAt": null,
          "url": "/api/hotels/bookings/hb_…/invoice"
        },
        "wallet": {
          "key": "wlt_…",
          "balance": 4000
        }
      }
    }
  },
  "customer.me.hotels": {
    "data": [
      {
        "id": 37,
        "number": "HB-1037",
        "status": "confirmed",
        "paymentStatus": "unpaid",
        "hotel": {
          "id": 4,
          "name": "Tea Garden Homestay",
          "propertyType": "hotel",
          "propertyTypeLabel": "Hotel"
        },
        "checkIn": "2027-02-04",
        "checkOut": "2027-02-06",
        "nights": 2,
        "currency": "INR",
        "total": 6405,
        "amountPaid": 0,
        "createdAt": "2026-12-16T14:59:30.000Z"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 10,
        "total": 2,
        "pageCount": 1
      },
      "linked": true
    }
  },
  "customer.me.hotel": {
    "data": {
      "id": 36,
      "number": "HB-1036",
      "key": "hb_…",
      "status": "confirmed",
      "statusLabel": "Confirmed",
      "paymentStatus": "paid",
      "hotel": {
        "id": 4,
        "name": "Tea Garden Homestay",
        "propertyType": "hotel",
        "propertyTypeLabel": "Hotel"
      },
      "checkIn": "2027-01-30",
      "checkOut": "2027-02-01",
      "nights": 2,
      "adults": 2,
      "children": 0,
      "guest": {
        "name": "Ravi Kumar",
        "email": "ravi@example.com",
        "phone": "+91 98765 43210",
        "whatsappSame": true,
        "whatsapp": null
      },
      "guests": [
        {
          "name": "Ravi Kumar",
          "age": 34
        }
      ],
      "specialRequests": null,
      "arrivalTime": null,
      "rooms": [
        {
          "roomType": "Garden Room",
          "ratePlan": "With breakfast",
          "mealPlan": "CP",
          "adults": 2,
          "children": 0,
          "total": 6930,
          "tax": 330,
          "beforeTax": 6600,
          "roomNumber": null
        }
      ],
      "currency": "INR",
      "subtotal": 6600,
      "discount": 0,
      "tax": 330,
      "total": 6930,
      "taxIncluded": 0,
      "subtotalInclTax": 6600,
      "discountInclTax": 0,
      "amountPaid": 6930,
      "refunded": 0,
      "balance": 0,
      "payNow": 6930,
      "paymentMethod": "Razorpay",
      "cancellation": {
        "canCancel": true,
        "days": 45,
        "percent": 0,
        "paid": 6930,
        "fee": 0,
        "refund": 6930,
        "due": 0,
        "refundTo": "wallet",
        "policy": {
          "refundable": true,
          "slabs": [
            {
              "fromDays": 1,
              "percent": 0
            }
          ],
          "freeCancellationUntil": "2027-01-29",
          "refundTo": "wallet",
          "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
        },
        "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
      },
      "createdAt": "2026-12-16T14:59:30.000Z",
      "payOnline": {
        "canPay": false,
        "balance": 0,
        "url": null,
        "message": "Nothing is due on this booking."
      },
      "invoice": {
        "available": true,
        "number": "INV/2026-27/0017",
        "issuedAt": "2026-12-16T14:59:30.000Z",
        "url": "/api/hotels/bookings/hb_…/invoice"
      },
      "wallet": {
        "key": "wlt_…",
        "balance": 4000
      }
    }
  },
  "customer.me.hotel.cancellation": {
    "data": {
      "canCancel": true,
      "days": 50,
      "percent": 0,
      "paid": 0,
      "fee": 0,
      "refund": 0,
      "due": 0,
      "refundTo": "wallet",
      "policy": {
        "refundable": true,
        "slabs": [
          {
            "fromDays": 1,
            "percent": 0
          }
        ],
        "freeCancellationUntil": "2027-02-03",
        "refundTo": "wallet",
        "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
      },
      "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
    }
  },
  "customer.me.hotel.pay": {
    "data": {
      "payment": {
        "provider": "razorpay",
        "keyId": "rzp_test_…",
        "razorpayOrderId": "order_…",
        "amount": 640500,
        "currency": "INR",
        "name": "Trip Quickly",
        "description": "Tea Garden Homestay · HB-1037 · balance",
        "prefill": {
          "name": "Ravi Kumar",
          "email": "ravi@example.com",
          "contact": "+91 98765 43210"
        },
        "verifyUrl": "/api/hotels/bookings/hb_…/razorpay/verify"
      },
      "booking": {
        "id": 37,
        "number": "HB-1037",
        "key": "hb_…",
        "status": "confirmed",
        "statusLabel": "Confirmed",
        "paymentStatus": "unpaid",
        "hotel": {
          "id": 4,
          "name": "Tea Garden Homestay",
          "propertyType": "hotel",
          "propertyTypeLabel": "Hotel"
        },
        "checkIn": "2027-02-04",
        "checkOut": "2027-02-06",
        "nights": 2,
        "adults": 2,
        "children": 0,
        "guest": {
          "name": "Ravi Kumar",
          "email": "ravi@example.com",
          "phone": "+91 98765 43210",
          "whatsappSame": true,
          "whatsapp": null
        },
        "guests": [
          {
            "name": "Ravi Kumar",
            "age": 34
          }
        ],
        "specialRequests": null,
        "arrivalTime": null,
        "rooms": [
          {
            "roomType": "Garden Room",
            "ratePlan": "Room only",
            "mealPlan": "EP",
            "adults": 2,
            "children": 0,
            "total": 6405,
            "tax": 305,
            "beforeTax": 6100,
            "roomNumber": null
          }
        ],
        "currency": "INR",
        "subtotal": 6100,
        "discount": 0,
        "tax": 305,
        "total": 6405,
        "taxIncluded": 0,
        "subtotalInclTax": 6100,
        "discountInclTax": 0,
        "amountPaid": 0,
        "refunded": 0,
        "balance": 6405,
        "payNow": 0,
        "paymentMethod": "Pay at the hotel",
        "cancellation": {
          "canCancel": true,
          "days": 50,
          "percent": 0,
          "paid": 0,
          "fee": 0,
          "refund": 0,
          "due": 0,
          "refundTo": "wallet",
          "policy": {
            "refundable": true,
            "slabs": [
              {
                "fromDays": 1,
                "percent": 0
              }
            ],
            "freeCancellationUntil": "2027-02-03",
            "refundTo": "wallet",
            "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
          },
          "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
        },
        "createdAt": "2026-12-16T14:59:30.000Z",
        "payOnline": {
          "canPay": true,
          "balance": 6405,
          "url": "/api/hotels/bookings/hb_…/pay",
          "message": null
        },
        "invoice": {
          "available": true,
          "number": null,
          "issuedAt": null,
          "url": "/api/hotels/bookings/hb_…/invoice"
        },
        "wallet": {
          "key": "wlt_…",
          "balance": 4000
        }
      }
    }
  },
  "customer.me.hotel.cancel#preview": {
    "data": {
      "preview": {
        "canCancel": true,
        "days": 50,
        "percent": 0,
        "paid": 0,
        "fee": 0,
        "refund": 0,
        "due": 0,
        "refundTo": "wallet",
        "policy": {
          "refundable": true,
          "slabs": [
            {
              "fromDays": 1,
              "percent": 0
            }
          ],
          "freeCancellationUntil": "2027-02-03",
          "refundTo": "wallet",
          "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
        },
        "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
      },
      "message": "Send { \"confirm\": true } to cancel."
    }
  },
  "customer.me.hotel.cancel": {
    "data": {
      "booking": {
        "number": "HB-1037",
        "key": "hb_…",
        "status": "cancelled",
        "statusLabel": "Cancelled",
        "paymentStatus": "unpaid",
        "hotel": {
          "id": 4,
          "name": "Tea Garden Homestay",
          "propertyType": "hotel",
          "propertyTypeLabel": "Hotel"
        },
        "checkIn": "2027-02-04",
        "checkOut": "2027-02-06",
        "nights": 2,
        "adults": 2,
        "children": 0,
        "guest": {
          "name": "Ravi Kumar",
          "email": "ravi@example.com",
          "phone": "+91 98765 43210",
          "whatsappSame": true,
          "whatsapp": null
        },
        "guests": [
          {
            "name": "Ravi Kumar",
            "age": 34
          }
        ],
        "specialRequests": null,
        "arrivalTime": null,
        "rooms": [
          {
            "roomType": "Garden Room",
            "ratePlan": "Room only",
            "mealPlan": "EP",
            "adults": 2,
            "children": 0,
            "total": 6405,
            "tax": 305,
            "beforeTax": 6100,
            "roomNumber": null
          }
        ],
        "currency": "INR",
        "subtotal": 6100,
        "discount": 0,
        "tax": 305,
        "total": 6405,
        "taxIncluded": 0,
        "subtotalInclTax": 6100,
        "discountInclTax": 0,
        "amountPaid": 0,
        "refunded": 0,
        "balance": 6405,
        "payNow": 0,
        "paymentMethod": "Pay at the hotel",
        "cancellation": {
          "canCancel": false,
          "days": 50,
          "percent": null,
          "paid": 0,
          "fee": null,
          "refund": null,
          "due": 0,
          "refundTo": "wallet",
          "policy": {
            "refundable": true,
            "slabs": [
              {
                "fromDays": 1,
                "percent": 0
              }
            ],
            "freeCancellationUntil": "2027-02-03",
            "refundTo": "wallet",
            "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
          },
          "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
        },
        "createdAt": "2026-12-16T14:59:30.000Z",
        "payOnline": {
          "canPay": false,
          "balance": 6405,
          "url": null,
          "message": "This booking cannot be paid now."
        },
        "invoice": {
          "available": false,
          "number": null,
          "issuedAt": null,
          "url": null
        },
        "wallet": {
          "key": "wlt_…",
          "balance": 4000
        }
      }
    }
  },
  "hotels.booking.cancel#preview": {
    "data": {
      "preview": {
        "canCancel": true,
        "days": 55,
        "percent": 0,
        "paid": 0,
        "fee": 0,
        "refund": 0,
        "due": 0,
        "refundTo": "wallet",
        "policy": {
          "refundable": true,
          "slabs": [
            {
              "fromDays": 1,
              "percent": 0
            }
          ],
          "freeCancellationUntil": "2027-02-08",
          "refundTo": "wallet",
          "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
        },
        "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
      },
      "message": "Send { \"confirm\": true } to cancel."
    }
  },
  "hotels.booking.cancel": {
    "data": {
      "number": "HB-1038",
      "key": "hb_…",
      "status": "cancelled",
      "statusLabel": "Cancelled",
      "paymentStatus": "unpaid",
      "hotel": {
        "id": 4,
        "name": "Tea Garden Homestay",
        "propertyType": "hotel",
        "propertyTypeLabel": "Hotel"
      },
      "checkIn": "2027-02-09",
      "checkOut": "2027-02-11",
      "nights": 2,
      "adults": 2,
      "children": 0,
      "guest": {
        "name": "Ravi Kumar",
        "email": "ravi@example.com",
        "phone": "+91 98765 43210",
        "whatsappSame": true,
        "whatsapp": null
      },
      "guests": [
        {
          "name": "Ravi Kumar",
          "age": 34
        }
      ],
      "specialRequests": null,
      "arrivalTime": null,
      "rooms": [
        {
          "roomType": "Garden Room",
          "ratePlan": "With breakfast",
          "mealPlan": "CP",
          "adults": 2,
          "children": 0,
          "total": 6930,
          "tax": 330,
          "beforeTax": 6600,
          "roomNumber": null
        }
      ],
      "currency": "INR",
      "subtotal": 6600,
      "discount": 0,
      "tax": 330,
      "total": 6930,
      "taxIncluded": 0,
      "subtotalInclTax": 6600,
      "discountInclTax": 0,
      "amountPaid": 0,
      "refunded": 0,
      "balance": 6930,
      "payNow": 6930,
      "paymentMethod": "Razorpay",
      "cancellation": {
        "canCancel": false,
        "days": 55,
        "percent": null,
        "paid": 0,
        "fee": null,
        "refund": null,
        "due": 0,
        "refundTo": "wallet",
        "policy": {
          "refundable": true,
          "slabs": [
            {
              "fromDays": 1,
              "percent": 0
            }
          ],
          "freeCancellationUntil": "2027-02-08",
          "refundTo": "wallet",
          "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
        },
        "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
      },
      "createdAt": "2026-12-16T14:59:31.000Z",
      "payOnline": {
        "canPay": false,
        "balance": 6930,
        "url": null,
        "message": "This booking cannot be paid now."
      },
      "invoice": {
        "available": false,
        "number": null,
        "issuedAt": null,
        "url": null
      },
      "wallet": {
        "key": "wlt_…",
        "balance": 4000
      }
    }
  },
  "customer.me.hotel.review": {
    "data": {
      "id": 17,
      "status": "pending",
      "message": "Thank you! Your review will appear after a quick check."
    }
  },
  "hotels.waitlist": {
    "data": {
      "id": 5,
      "status": "waiting",
      "message": "You are on the waitlist. We will contact you as soon as a room frees up."
    }
  },
  "hotels.booking.review": {
    "data": {
      "id": 18,
      "status": "pending",
      "message": "Thank you! Your review will appear after a quick check."
    }
  },
  "customer.me.reviews": {
    "data": [
      {
        "id": 19,
        "subject": {
          "type": "hotel",
          "id": 7,
          "name": "Apple Orchard Homestay · Homestay & Villa"
        },
        "booking": "HV-1040",
        "rating": 5,
        "ratings": null,
        "title": "Lovely stay",
        "body": "Clean rooms and kind staff.",
        "tripType": "couple",
        "travelDate": "2026-12-09",
        "status": "pending",
        "statusLabel": "Waiting for a check",
        "reply": null,
        "repliedAt": null,
        "createdAt": "2026-12-16T14:59:33.000Z"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 20,
        "total": 3,
        "pageCount": 1
      }
    }
  },
  "customer.me.waitlist.join": {
    "data": {
      "id": 7,
      "status": "waiting",
      "message": "You are on the waitlist. We will contact you as soon as there is space."
    }
  },
  "customer.me.waitlist": {
    "data": [
      {
        "id": 7,
        "subject": {
          "type": "personal-package",
          "id": 6,
          "hotelId": null
        },
        "date": "2027-02-24",
        "dateTo": null,
        "quantity": 2,
        "status": "waiting",
        "statusLabel": "Waiting",
        "offerExpiresAt": null,
        "note": null,
        "createdAt": "2026-12-16T14:59:33.000Z",
        "canCancel": true
      }
    ]
  },
  "customer.me.waitlist.cancel": {
    "data": {
      "id": 7,
      "status": "cancelled"
    }
  },
  "referrals.program": {
    "data": {
      "active": true,
      "youGet": "₹500",
      "friendGets": "₹250",
      "when": "Booking paid in full",
      "minBooking": 1000,
      "appliesTo": [
        "packages",
        "hotels"
      ],
      "newCustomersOnly": true,
      "creditExpiryDays": 365,
      "terms": "Share your code. When a friend makes their first booking with it, you both get TripQuickly Wallet money for your next package or hotel booking.",
      "wallet": "TripQuickly Wallet"
    }
  },
  "customer.me.referral": {
    "data": {
      "linked": true,
      "active": true,
      "code": "TQ-F5CW2M",
      "shareUrl": null,
      "youGet": "₹500",
      "friendGets": "₹250",
      "terms": "Share your code. When a friend makes their first booking with it, you both get TripQuickly Wallet money for your next package or hotel booking.",
      "referrals": [],
      "earned": 0,
      "pending": 0,
      "wallet": "TripQuickly Wallet"
    }
  },
  "referrals.validate": {
    "data": {
      "valid": true,
      "code": "TQ-R6MWH2",
      "referrer": "Priya",
      "reward": "₹250",
      "message": "Code TQ-R6MWH2 applied: you get ₹250 in your TripQuickly Wallet after your first booking of ₹1,000 or more."
    }
  },
  "referrals.apply": {
    "data": {
      "status": "pending",
      "label": "Waiting for first booking",
      "code": "TQ-R6MWH2",
      "expiresAt": "2027-03-16T14:59:34.027Z"
    }
  },
  "referrals.me": {
    "data": {
      "active": true,
      "code": "TQ-F5CW2M",
      "shareUrl": null,
      "youGet": "₹500",
      "friendGets": "₹250",
      "terms": "Share your code. When a friend makes their first booking with it, you both get TripQuickly Wallet money for your next package or hotel booking.",
      "referrals": [],
      "earned": 0,
      "pending": 0,
      "wallet": "TripQuickly Wallet"
    }
  },
  "customer.me.referral.apply": {
    "data": {
      "status": "pending",
      "code": "TQ-R6MWH2",
      "expiresAt": "2027-03-16T14:59:34.173Z"
    }
  },
  "agents.apply": {
    "data": {
      "status": "pending",
      "message": "Thank you — our team will review your application and email you."
    }
  },
  "agents.code": {
    "data": {
      "valid": true,
      "code": "AG-U6QYRB",
      "agent": "Ravi Holidays"
    }
  },
  "contact.form": {
    "data": {
      "fields": {
        "name": "required",
        "email": "optional",
        "phone_no": "optional",
        "place": "optional",
        "message": "required"
      },
      "requireEmailOrPhone": true,
      "limits": {
        "name": {
          "min": 2,
          "max": 100
        },
        "place": {
          "min": 2,
          "max": 100
        },
        "message": {
          "min": 10,
          "max": 2000,
          "maxLinks": 2
        }
      },
      "phone": {
        "defaultCountry": "+91",
        "accepts": "10-digit Indian numbers (with or without +91 / 0) or international numbers with + and the country code, e.g. +44 20 7946 0958"
      },
      "honeypotField": "website",
      "successMessage": "Thank you! We have received your message and will get back to you within 24 hours."
    }
  },
  "contact.send": {
    "data": {
      "reference": "CQ-000008",
      "message": "Thank you! We have received your message and will get back to you within 24 hours."
    }
  },
  "media.list": {
    "data": [
      {
        "id": 25,
        "name": "hotel6.jpg",
        "alternativeText": "Havelock Bay Resort (demo image)",
        "caption": null,
        "width": 1600,
        "height": 1000,
        "mime": "image/jpeg",
        "ext": ".jpg",
        "size": 40894,
        "url": "/uploads/dummy/dummy-hotel6-b3c07e.jpg",
        "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
        "folderId": null,
        "kind": "image",
        "createdAt": "2026-12-12T13:17:36.000Z",
        "updatedAt": "2026-12-12T13:17:36.000Z",
        "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-hotel6-b3c07e.jpg",
        "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
        "formats": {
          "thumbnail": {
            "url": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
            "width": 245,
            "height": 156,
            "size": 2802,
            "mime": "image/webp",
            "label": "Thumbnail"
          },
          "small": {
            "url": "/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
            "width": 500,
            "height": 313,
            "size": 4984,
            "mime": "image/webp",
            "label": "Small"
          },
          "medium": {
            "url": "/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
            "width": 750,
            "height": 469,
            "size": 7306,
            "mime": "image/webp",
            "label": "Medium"
          },
          "large": {
            "url": "/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
            "width": 1000,
            "height": 625,
            "size": 9364,
            "mime": "image/webp",
            "label": "Large"
          }
        },
        "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp 500w,…",
        "focalPoint": null
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 5,
        "total": 30,
        "pageCount": 6
      }
    }
  },
  "media.one": {
    "data": {
      "id": 25,
      "name": "hotel6.jpg",
      "alternativeText": "Havelock Bay Resort (demo image)",
      "caption": null,
      "width": 1600,
      "height": 1000,
      "mime": "image/jpeg",
      "ext": ".jpg",
      "size": 40894,
      "url": "/uploads/dummy/dummy-hotel6-b3c07e.jpg",
      "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
      "folderId": null,
      "kind": "image",
      "createdAt": "2026-12-12T13:17:36.000Z",
      "updatedAt": "2026-12-12T13:17:36.000Z",
      "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-hotel6-b3c07e.jpg",
      "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
      "formats": {
        "thumbnail": {
          "url": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
          "width": 245,
          "height": 156,
          "size": 2802,
          "mime": "image/webp",
          "label": "Thumbnail"
        },
        "small": {
          "url": "/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
          "width": 500,
          "height": 313,
          "size": 4984,
          "mime": "image/webp",
          "label": "Small"
        },
        "medium": {
          "url": "/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
          "width": 750,
          "height": 469,
          "size": 7306,
          "mime": "image/webp",
          "label": "Medium"
        },
        "large": {
          "url": "/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
          "width": 1000,
          "height": 625,
          "size": 9364,
          "mime": "image/webp",
          "label": "Large"
        }
      },
      "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp 500w,…",
      "focalPoint": null
    },
    "meta": {}
  },
  "core.info": {
    "data": {
      "name": "v1",
      "label": "Version 1",
      "status": "active",
      "isDefault": true,
      "snapshotAt": null,
      "contentTypes": [
        {
          "uid": "page",
          "displayName": "Page",
          "kind": "collectionType",
          "endpoint": "/api/v1/pages",
          "draftAndPublish": true,
          "fields": [
            {
              "name": "seo",
              "type": "component",
              "required": false,
              "component": "shared.seo",
              "repeatable": false
            }
          ]
        }
      ]
    }
  },
  "auth.rules": {
    "data": {
      "minLength": 10,
      "maxLength": 128,
      "requireUppercase": true,
      "requireLowercase": true,
      "requireNumber": true,
      "requireSymbol": false,
      "historyCount": 5,
      "notEmail": true,
      "list": [
        "At least 10 characters",
        "An uppercase letter (A–Z)",
        "A lowercase letter (a–z)",
        "A number (0–9)",
        "Not the same as your email address"
      ]
    }
  },
  "auth.login": {
    "jwt": "eyJhbGciOiJIUzI1NiIs…",
    "user": {
      "id": 2,
      "firstname": "Aarav",
      "lastname": "Mehta",
      "email": "admin.demo@example.com",
      "username": null,
      "isActive": true,
      "roleId": 3,
      "lastLoginAt": "2026-12-16T14:59:34.620Z",
      "createdAt": "2026-12-12T14:34:24.000Z",
      "updatedAt": "2026-12-16T14:59:34.620Z",
      "avatar": null,
      "role": {
        "id": 3,
        "name": "Admin",
        "code": "admin"
      }
    }
  },
  "users.me": {
    "data": {
      "id": 2,
      "firstname": "Aarav",
      "lastname": "Mehta",
      "email": "admin.demo@example.com",
      "username": null,
      "isActive": true,
      "roleId": 3,
      "lastLoginAt": "2026-12-16T14:59:34.000Z",
      "createdAt": "2026-12-12T14:34:24.000Z",
      "updatedAt": "2026-12-16T14:59:34.000Z",
      "avatar": null,
      "role": {
        "id": 3,
        "name": "Admin",
        "code": "admin"
      }
    }
  },
  "auth.register": {
    "jwt": "eyJhbGciOiJIUzI1NiIs…",
    "user": {
      "id": 8,
      "firstname": "Ravi",
      "lastname": "Kumar",
      "email": "ravi@example.com",
      "username": "ravi_k",
      "isActive": true,
      "roleId": 6,
      "lastLoginAt": null,
      "createdAt": "2026-12-16T14:59:35.000Z",
      "updatedAt": "2026-12-16T14:59:35.000Z",
      "avatar": null,
      "role": {
        "id": 6,
        "name": "Authenticated Public",
        "code": "authenticated"
      }
    }
  },
  "content.single": {
    "data": {
      "id": 1,
      "site_name": "TripQuickly",
      "tagline": "Just Go..",
      "favicon": null,
      "logo": null,
      "contact_email": null,
      "contact_phone": null,
      "address": null,
      "seo": null,
      "createdAt": "2026-12-14T16:37:55.000Z",
      "updatedAt": "2026-12-14T16:37:55.000Z"
    },
    "meta": {}
  },
  "content.create": {
    "data": {
      "id": 9,
      "title": "Monsoon in Kerala",
      "slug": "monsoon-in-kerala",
      "excerpt": null,
      "body": null,
      "featured_image": null,
      "author": null,
      "tags": null,
      "seo": null,
      "status": "draft",
      "publishedAt": null,
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-16T14:59:36.000Z",
      "updatedAt": "2026-12-16T14:59:36.000Z"
    },
    "meta": {}
  },
  "content.update": {
    "data": {
      "id": 9,
      "title": "Monsoon in Kerala (edited)",
      "slug": "monsoon-in-kerala",
      "excerpt": null,
      "body": null,
      "featured_image": null,
      "author": null,
      "tags": null,
      "seo": null,
      "status": "draft",
      "publishedAt": null,
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-16T14:59:36.000Z",
      "updatedAt": "2026-12-16T14:59:36.000Z"
    },
    "meta": {}
  },
  "content.publish": {
    "data": {
      "id": 9,
      "title": "Monsoon in Kerala (edited)",
      "slug": "monsoon-in-kerala",
      "excerpt": null,
      "body": null,
      "featured_image": null,
      "author": null,
      "tags": null,
      "seo": null,
      "status": "published",
      "publishedAt": "2026-12-16T14:59:36.000Z",
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-16T14:59:36.000Z",
      "updatedAt": "2026-12-16T14:59:36.000Z"
    },
    "meta": {}
  },
  "content.unpublish": {
    "data": {
      "id": 9,
      "title": "Monsoon in Kerala (edited)",
      "slug": "monsoon-in-kerala",
      "excerpt": null,
      "body": null,
      "featured_image": null,
      "author": null,
      "tags": null,
      "seo": null,
      "status": "draft",
      "publishedAt": null,
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-16T14:59:36.000Z",
      "updatedAt": "2026-12-16T14:59:36.000Z"
    },
    "meta": {}
  },
  "content.delete": {
    "data": {
      "id": 9
    },
    "meta": {
      "trashed": true,
      "restore": "/api/v1/blogs/9/restore"
    }
  },
  "content.restore": {
    "data": {
      "id": 9,
      "title": "Monsoon in Kerala (edited)",
      "slug": "monsoon-in-kerala",
      "excerpt": null,
      "body": null,
      "featured_image": null,
      "author": null,
      "tags": null,
      "seo": null,
      "status": "draft",
      "publishedAt": null,
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-16T14:59:36.000Z",
      "updatedAt": "2026-12-16T14:59:36.000Z"
    },
    "meta": {
      "restored": true
    }
  },
  "auth.change": {
    "ok": true,
    "message": "Password changed. Other devices were signed out.",
    "jwt": "eyJhbGciOiJIUzI1NiIs…",
    "user": {
      "id": 2,
      "firstname": "Aarav",
      "lastname": "Mehta",
      "email": "admin.demo@example.com",
      "username": null,
      "isActive": true,
      "roleId": 3,
      "lastLoginAt": "2026-12-16T14:59:34.000Z",
      "createdAt": "2026-12-12T14:34:24.000Z",
      "updatedAt": "2026-12-16T14:59:37.000Z",
      "avatar": null,
      "role": {
        "id": 3,
        "name": "Admin",
        "code": "admin"
      }
    }
  },
  "auth.forgot": {
    "ok": true,
    "message": "If an account exists for this email, a reset link has been sent. It expires in 1 hour."
  },
  "auth.reset": {
    "ok": true,
    "message": "Password updated.",
    "jwt": "eyJhbGciOiJIUzI1NiIs…",
    "user": {
      "id": 2,
      "firstname": "Aarav",
      "lastname": "Mehta",
      "email": "admin.demo@example.com",
      "username": null,
      "isActive": true,
      "roleId": 3,
      "lastLoginAt": "2026-12-16T14:59:34.000Z",
      "createdAt": "2026-12-12T14:34:24.000Z",
      "updatedAt": "2026-12-16T14:59:40.000Z",
      "avatar": null,
      "role": {
        "id": 3,
        "name": "Admin",
        "code": "admin"
      }
    }
  },
  "customer.logout": {
    "data": {
      "ok": true,
      "message": "Signed out on every device."
    }
  },
  "store.packages#personal-package": {
    "data": [
      {
        "type": "personal-package",
        "id": 1,
        "name": "Manali Honeymoon Special",
        "currency": "INR",
        "packageType": "Personal Package",
        "rating": {
          "average": 5,
          "count": 1
        },
        "bookingStyle": "any-date",
        "travelDate": {
          "required": true,
          "choose": "any",
          "earliest": "2026-12-23",
          "closesDaysBefore": 7
        },
        "price": 19710,
        "priceHtml": "₹19,710.00",
        "regularPrice": 24000,
        "salePrice": 19710,
        "priceSplit": {
          "price": 18771.43,
          "tax": 938.57,
          "total": 19710,
          "taxRate": 5
        },
        "regularPriceSplit": {
          "price": 22857.14,
          "tax": 1142.86,
          "total": 24000,
          "taxRate": 5
        },
        "pricesIncludeTax": true,
        "taxRate": 5,
        "onSale": true,
        "activeSale": {
          "price": 21900,
          "startDate": "2026-12-08",
          "endDate": "2027-01-06"
        },
        "sales": [
          {
            "price": 21900,
            "startDate": "2026-12-08",
            "endDate": "2027-01-06",
            "status": "running"
          },
          {
            "price": 19710,
            "startDate": "2026-12-12",
            "endDate": "2026-12-18",
            "status": "running",
            "offer": "Weekend flash sale (demo)"
          }
        ],
        "percentageOfSales": 17.88,
        "salesPriceSplit": {
          "price": 18771.43,
          "tax": 938.57,
          "total": 19710,
          "taxRate": 5
        },
        "fixedDates": null,
        "persons": {
          "min": 2,
          "max": 2,
          "seatsPerTravelDate": 2
        },
        "festival": null,
        "offer": {
          "id": 2,
          "name": "Weekend flash sale (demo)",
          "badge": "Flash sale",
          "key": "2:0",
          "endsAt": "2026-12-16T23:59",
          "minPersons": 2,
          "maxPersons": null
        },
        "purchasable": true,
        "variants": [
          {
            "key": "budget",
            "name": "Budget",
            "description": "Guest house near the beach",
            "hotelCategory": "Budget",
            "default": true,
            "price": 11350,
            "priceSplit": {
              "price": 10809.52,
              "tax": 540.48,
              "total": 11350,
              "taxRate": 5
            },
            "regularPrice": 12900,
            "extra": -2600
          }
        ],
        "entry": {
          "id": 1,
          "title": "Manali Honeymoon Special",
          "slug": "manali-honeymoon-special",
          "destinations": [
            {
              "id": 9,
              "name": "Manali",
              "slug": "manali",
              "level": "Place",
              "code": null,
              "region": "National",
              "full_path": "India › North India › Himachal Pradesh › Manali",
              "short_description": "Manali — tours, hotels and travel tips.",
              "description": "<p>Discover Manali with Trip Quickly.</p>",
              "status": "published",
              "publishedAt": "2026-12-12T13:17:37.000Z",
              "isFeatured": false,
              "createdAt": "2026-12-12T13:17:37.000Z",
              "updatedAt": "2026-12-12T13:17:37.000Z"
            }
          ],
          "categories": [
            {
              "id": 15,
              "name": "Honeymoon",
              "slug": "honeymoon",
              "level": 2,
              "full_path": "Holidays › Honeymoon",
              "sort_order": 0,
              "short_description": "Honeymoon packages.",
              "description": null,
              "status": "published",
              "publishedAt": "2026-12-12T13:17:39.000Z",
              "isFeatured": false,
              "createdAt": "2026-12-12T13:17:39.000Z",
              "updatedAt": "2026-12-12T13:17:39.000Z"
            }
          ],
          "duration_days": 5,
          "duration_nights": 4,
          "trip_type": null,
          "hotel_category": null,
          "hotel_category_rating": null,
          "train_ticket_included": false,
          "flight_ticket_included": false,
          "excerpt": "Candle-light dinner, flower bed decoration and a private cab for Solang and the Atal Tunnel.",
          "description": "<p>Candle-light dinner, flower bed decoration and a private cab for Solang and the Atal Tunnel.</p>",
          "featured_image": {
            "id": 18,
            "name": "honeymoon.jpg",
            "alternativeText": "Honeymoon Holidays (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 42129,
            "url": "/uploads/dummy/dummy-honeymoon-6dbfc8.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-honeymoon-6dbfc8.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:34.000Z",
            "updatedAt": "2026-12-12T13:17:34.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-honeymoon-6dbfc8.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-honeymoon-6dbfc8.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-honeymoon-6dbfc8.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-honeymoon-6dbfc8.webp",
                "width": 245,
                "height": 156,
                "size": 2252,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-honeymoon-6dbfc8.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-honeymoon-6dbfc8.webp",
                "width": 500,
                "height": 313,
                "size": 5108,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-honeymoon-6dbfc8.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-honeymoon-6dbfc8.webp",
                "width": 750,
                "height": 469,
                "size": 7942,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-honeymoon-6dbfc8.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-honeymoon-6dbfc8.webp",
                "width": 1000,
                "height": 625,
                "size": 10942,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-honeymoon-6dbfc8.webp 500w,…",
            "focalPoint": null
          },
          "gallery": [
            {
              "id": 5,
              "name": "himachal.jpg",
              "alternativeText": "Himachal Hills (demo image)",
              "caption": null,
              "width": 1600,
              "height": 1000,
              "mime": "image/jpeg",
              "ext": ".jpg",
              "size": 36883,
              "url": "/uploads/dummy/dummy-himachal-c46641.jpg",
              "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-himachal-c46641.webp",
              "folderId": null,
              "kind": "image",
              "createdAt": "2026-12-12T13:17:31.000Z",
              "updatedAt": "2026-12-12T13:17:31.000Z",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-himachal-c46641.jpg",
              "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-himachal-c46641.webp",
              "formats": {
                "thumbnail": {
                  "url": "/uploads/dummy/formats/thumbnail_dummy-himachal-c46641.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-himachal-c46641.webp",
                  "width": 245,
                  "height": 156,
                  "size": 1870,
                  "mime": "image/webp",
                  "label": "Thumbnail"
                },
                "small": {
                  "url": "/uploads/dummy/formats/small_dummy-himachal-c46641.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-himachal-c46641.webp",
                  "width": 500,
                  "height": 313,
                  "size": 4030,
                  "mime": "image/webp",
                  "label": "Small"
                },
                "medium": {
                  "url": "/uploads/dummy/formats/medium_dummy-himachal-c46641.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-himachal-c46641.webp",
                  "width": 750,
                  "height": 469,
                  "size": 6532,
                  "mime": "image/webp",
                  "label": "Medium"
                },
                "large": {
                  "url": "/uploads/dummy/formats/large_dummy-himachal-c46641.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-himachal-c46641.webp",
                  "width": 1000,
                  "height": 625,
                  "size": 8948,
                  "mime": "image/webp",
                  "label": "Large"
                }
              },
              "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-himachal-c46641.webp 500w,…",
              "focalPoint": null
            }
          ],
          "inclusions": null,
          "itinerary": [
            {
              "day": 1,
              "title": "Arrive in Manali",
              "description": "<p>Welcome drink and cake.</p>",
              "meals": "None",
              "photos": [
                {
                  "id": 18,
                  "name": "honeymoon.jpg",
                  "alternativeText": "Honeymoon Holidays (demo image)",
                  "caption": null,
                  "width": 1600,
                  "height": 1000,
                  "mime": "image/jpeg",
                  "ext": ".jpg",
                  "size": 42129,
                  "url": "/uploads/dummy/dummy-honeymoon-6dbfc8.jpg",
                  "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-honeymoon-6dbfc8.webp",
                  "folderId": null,
                  "kind": "image",
                  "createdAt": "2026-12-12T13:17:34.000Z",
                  "updatedAt": "2026-12-12T13:17:34.000Z",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-honeymoon-6dbfc8.jpg",
                  "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-honeymoon-6dbfc8.webp",
                  "formats": {
                    "thumbnail": {
                      "url": "/uploads/dummy/formats/thumbnail_dummy-honeymoon-6dbfc8.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-honeymoon-6dbfc8.webp",
                      "width": 245,
                      "height": 156,
                      "size": 2252,
                      "mime": "image/webp",
                      "label": "Thumbnail"
                    },
                    "small": {
                      "url": "/uploads/dummy/formats/small_dummy-honeymoon-6dbfc8.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-honeymoon-6dbfc8.webp",
                      "width": 500,
                      "height": 313,
                      "size": 5108,
                      "mime": "image/webp",
                      "label": "Small"
                    },
                    "medium": {
                      "url": "/uploads/dummy/formats/medium_dummy-honeymoon-6dbfc8.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-honeymoon-6dbfc8.webp",
                      "width": 750,
                      "height": 469,
                      "size": 7942,
                      "mime": "image/webp",
                      "label": "Medium"
                    },
                    "large": {
                      "url": "/uploads/dummy/formats/large_dummy-honeymoon-6dbfc8.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-honeymoon-6dbfc8.webp",
                      "width": 1000,
                      "height": 625,
                      "size": 10942,
                      "mime": "image/webp",
                      "label": "Large"
                    }
                  },
                  "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-honeymoon-6dbfc8.webp 500w,…",
                  "focalPoint": null
                }
              ]
            }
          ],
          "seo": {
            "meta_title": "Manali Honeymoon Special | Trip Quickly",
            "meta_description": "Candle-light dinner, flower bed decoration and a private cab for Solang and the Atal Tunnel.",
            "keywords": null,
            "canonical_url": null,
            "og_image": {
              "id": 18,
              "name": "honeymoon.jpg",
              "alternativeText": "Honeymoon Holidays (demo image)",
              "caption": null,
              "width": 1600,
              "height": 1000,
              "mime": "image/jpeg",
              "ext": ".jpg",
              "size": 42129,
              "url": "/uploads/dummy/dummy-honeymoon-6dbfc8.jpg",
              "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-honeymoon-6dbfc8.webp",
              "folderId": null,
              "kind": "image",
              "createdAt": "2026-12-12T13:17:34.000Z",
              "updatedAt": "2026-12-12T13:17:34.000Z",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-honeymoon-6dbfc8.jpg",
              "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-honeymoon-6dbfc8.webp",
              "formats": {
                "thumbnail": {
                  "url": "/uploads/dummy/formats/thumbnail_dummy-honeymoon-6dbfc8.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-honeymoon-6dbfc8.webp",
                  "width": 245,
                  "height": 156,
                  "size": 2252,
                  "mime": "image/webp",
                  "label": "Thumbnail"
                },
                "small": {
                  "url": "/uploads/dummy/formats/small_dummy-honeymoon-6dbfc8.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-honeymoon-6dbfc8.webp",
                  "width": 500,
                  "height": 313,
                  "size": 5108,
                  "mime": "image/webp",
                  "label": "Small"
                },
                "medium": {
                  "url": "/uploads/dummy/formats/medium_dummy-honeymoon-6dbfc8.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-honeymoon-6dbfc8.webp",
                  "width": 750,
                  "height": 469,
                  "size": 7942,
                  "mime": "image/webp",
                  "label": "Medium"
                },
                "large": {
                  "url": "/uploads/dummy/formats/large_dummy-honeymoon-6dbfc8.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-honeymoon-6dbfc8.webp",
                  "width": 1000,
                  "height": 625,
                  "size": 10942,
                  "mime": "image/webp",
                  "label": "Large"
                }
              },
              "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-honeymoon-6dbfc8.webp 500w,…",
              "focalPoint": null
            },
            "no_index": false
          },
          "package_data": {
            "enabled": true,
            "trip_scope": "National",
            "regular_price": 24000,
            "min_persons": 2,
            "max_persons": 2,
            "overbook_seats": null,
            "variants": [],
            "seats_per_date": 10,
            "sales": [
              {
                "price": 21900,
                "start_date": "2026-12-08",
                "end_date": "2027-01-06"
              }
            ]
          },
          "author": {
            "id": 3,
            "firstname": "Diya",
            "lastname": "Kapoor",
            "username": null
          },
          "status": "published",
          "publishedAt": "2026-12-12T13:17:42.000Z",
          "scheduledAt": null,
          "isFeatured": true,
          "createdAt": "2026-12-12T13:17:42.000Z",
          "updatedAt": "2026-12-14T18:23:44.000Z"
        }
      }
    ],
    "meta": {
      "types": [
        "group-package",
        "personal-package"
      ],
      "type": "personal-package",
      "pagination": {
        "page": 1,
        "pageSize": 50,
        "pageCount": 1,
        "total": 6
      }
    }
  },
  "store.package#personal-package": {
    "data": {
      "type": "personal-package",
      "id": 6,
      "name": "Andaman Island Hopper",
      "currency": "INR",
      "packageType": "Personal Package",
      "rating": null,
      "bookingStyle": "any-date",
      "travelDate": {
        "required": true,
        "choose": "any",
        "earliest": "2026-12-23",
        "closesDaysBefore": 7
      },
      "price": 28710,
      "priceHtml": "₹28,710.00",
      "regularPrice": 34500,
      "salePrice": 28710,
      "priceSplit": {
        "price": 27342.86,
        "tax": 1367.14,
        "total": 28710,
        "taxRate": 5
      },
      "regularPriceSplit": {
        "price": 32857.14,
        "tax": 1642.86,
        "total": 34500,
        "taxRate": 5
      },
      "pricesIncludeTax": true,
      "taxRate": 5,
      "onSale": true,
      "activeSale": {
        "price": 31900,
        "startDate": "2026-12-10",
        "endDate": "2027-01-02"
      },
      "sales": [
        {
          "price": 31900,
          "startDate": "2026-12-10",
          "endDate": "2027-01-02",
          "status": "running"
        },
        {
          "price": 28710,
          "startDate": "2026-12-12",
          "endDate": "2026-12-18",
          "status": "running",
          "offer": "Weekend flash sale (demo)"
        }
      ],
      "percentageOfSales": 16.78,
      "salesPriceSplit": {
        "price": 27342.86,
        "tax": 1367.14,
        "total": 28710,
        "taxRate": 5
      },
      "fixedDates": null,
      "persons": {
        "min": 2,
        "max": 6,
        "seatsPerTravelDate": 2
      },
      "festival": null,
      "offer": {
        "id": 2,
        "name": "Weekend flash sale (demo)",
        "badge": "Flash sale",
        "key": "2:0",
        "endsAt": "2026-12-16T23:59",
        "minPersons": 2,
        "maxPersons": null
      },
      "purchasable": true,
      "variants": [],
      "entry": {
        "id": 6,
        "title": "Andaman Island Hopper",
        "slug": "andaman-island-hopper",
        "destinations": [
          {
            "id": 32,
            "name": "Port Blair",
            "slug": "port-blair",
            "level": "Place",
            "code": null,
            "region": "National",
            "full_path": "India › South India › Andaman & Nicobar › Port Blair",
            "short_description": "Port Blair — tours, hotels and travel tips.",
            "description": "<p>Discover Port Blair with Trip Quickly.</p>",
            "status": "published",
            "publishedAt": "2026-12-12T13:17:37.000Z",
            "isFeatured": false,
            "createdAt": "2026-12-12T13:17:37.000Z",
            "updatedAt": "2026-12-12T13:17:37.000Z"
          }
        ],
        "categories": [
          {
            "id": 17,
            "name": "Beach",
            "slug": "beach",
            "level": 2,
            "full_path": "Holidays › Beach",
            "sort_order": 2,
            "short_description": "Beach packages.",
            "description": null,
            "status": "published",
            "publishedAt": "2026-12-12T13:17:39.000Z",
            "isFeatured": false,
            "createdAt": "2026-12-12T13:17:39.000Z",
            "updatedAt": "2026-12-12T13:17:39.000Z"
          }
        ],
        "duration_days": 6,
        "duration_nights": 5,
        "trip_type": null,
        "hotel_category": null,
        "hotel_category_rating": null,
        "train_ticket_included": false,
        "flight_ticket_included": false,
        "excerpt": "Radhanagar beach, a try-dive at Elephant beach and the Cellular Jail light show.",
        "description": "<p>Radhanagar beach, a try-dive at Elephant beach and the Cellular Jail light show.</p>",
        "featured_image": {
          "id": 11,
          "name": "andaman.jpg",
          "alternativeText": "Andaman Islands (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 38792,
          "url": "/uploads/dummy/dummy-andaman-953c84.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:32.000Z",
          "updatedAt": "2026-12-12T13:17:32.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-andaman-953c84.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
              "width": 245,
              "height": 156,
              "size": 2100,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
              "width": 500,
              "height": 313,
              "size": 4754,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
              "width": 750,
              "height": 469,
              "size": 7412,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
              "width": 1000,
              "height": 625,
              "size": 10304,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp 500w,…",
          "focalPoint": null
        },
        "gallery": [
          {
            "id": 11,
            "name": "andaman.jpg",
            "alternativeText": "Andaman Islands (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 38792,
            "url": "/uploads/dummy/dummy-andaman-953c84.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:32.000Z",
            "updatedAt": "2026-12-12T13:17:32.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-andaman-953c84.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                "width": 245,
                "height": 156,
                "size": 2100,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
                "width": 500,
                "height": 313,
                "size": 4754,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
                "width": 750,
                "height": 469,
                "size": 7412,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
                "width": 1000,
                "height": 625,
                "size": 10304,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp 500w,…",
            "focalPoint": null
          }
        ],
        "inclusions": null,
        "itinerary": [
          {
            "day": 1,
            "title": "Arrive Port Blair",
            "description": "<p>Cellular Jail light show.</p>",
            "meals": "None",
            "photos": [
              {
                "id": 11,
                "name": "andaman.jpg",
                "alternativeText": "Andaman Islands (demo image)",
                "caption": null,
                "width": 1600,
                "height": 1000,
                "mime": "image/jpeg",
                "ext": ".jpg",
                "size": 38792,
                "url": "/uploads/dummy/dummy-andaman-953c84.jpg",
                "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                "folderId": null,
                "kind": "image",
                "createdAt": "2026-12-12T13:17:32.000Z",
                "updatedAt": "2026-12-12T13:17:32.000Z",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-andaman-953c84.jpg",
                "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                "formats": {
                  "thumbnail": {
                    "url": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                    "width": 245,
                    "height": 156,
                    "size": 2100,
                    "mime": "image/webp",
                    "label": "Thumbnail"
                  },
                  "small": {
                    "url": "/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
                    "width": 500,
                    "height": 313,
                    "size": 4754,
                    "mime": "image/webp",
                    "label": "Small"
                  },
                  "medium": {
                    "url": "/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
                    "width": 750,
                    "height": 469,
                    "size": 7412,
                    "mime": "image/webp",
                    "label": "Medium"
                  },
                  "large": {
                    "url": "/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
                    "width": 1000,
                    "height": 625,
                    "size": 10304,
                    "mime": "image/webp",
                    "label": "Large"
                  }
                },
                "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp 500w,…",
                "focalPoint": null
              }
            ]
          }
        ],
        "seo": {
          "meta_title": "Andaman Island Hopper | Trip Quickly",
          "meta_description": "Radhanagar beach, a try-dive at Elephant beach and the Cellular Jail light show.",
          "keywords": null,
          "canonical_url": null,
          "og_image": {
            "id": 11,
            "name": "andaman.jpg",
            "alternativeText": "Andaman Islands (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 38792,
            "url": "/uploads/dummy/dummy-andaman-953c84.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:32.000Z",
            "updatedAt": "2026-12-12T13:17:32.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-andaman-953c84.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                "width": 245,
                "height": 156,
                "size": 2100,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
                "width": 500,
                "height": 313,
                "size": 4754,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
                "width": 750,
                "height": 469,
                "size": 7412,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
                "width": 1000,
                "height": 625,
                "size": 10304,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp 500w,…",
            "focalPoint": null
          },
          "no_index": false
        },
        "package_data": {
          "enabled": true,
          "trip_scope": "National",
          "regular_price": 34500,
          "min_persons": 2,
          "max_persons": 6,
          "overbook_seats": null,
          "variants": [],
          "seats_per_date": 16,
          "sales": [
            {
              "price": 31900,
              "start_date": "2026-12-10",
              "end_date": "2027-01-02"
            }
          ]
        },
        "author": {
          "id": 1,
          "firstname": "Super",
          "lastname": "Admin",
          "username": null
        },
        "status": "published",
        "publishedAt": "2026-12-12T13:17:42.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:42.000Z",
        "updatedAt": "2026-12-14T18:23:44.000Z"
      }
    }
  },
  "hotels.meta#homestay-villa": {
    "data": {
      "currency": "INR",
      "pricesIncludeTax": false,
      "childFreeAge": 5,
      "maxNights": 30,
      "maxRooms": 10,
      "propertyTypes": [
        {
          "key": "hotel",
          "label": "Hotel",
          "plural": "Hotels"
        }
      ],
      "categories": [
        {
          "id": 22,
          "name": "Budget",
          "slug": "budget",
          "kind": "class",
          "parentId": null,
          "level": 1,
          "propertyType": "homestay-villa"
        }
      ],
      "locations": [
        {
          "id": 26,
          "name": "Himachal Pradesh",
          "slug": "himachal-pradesh",
          "kind": "state",
          "parentId": 25,
          "level": 2,
          "depth": 1,
          "path": "India › Himachal Pradesh",
          "propertyType": "homestay-villa"
        }
      ],
      "amenities": {
        "hotel": {
          "wifi": "Free Wi-Fi",
          "parking": "Free parking",
          "pool": "Swimming pool",
          "restaurant": "Restaurant",
          "bar": "Bar",
          "room_service": "24-hour room service",
          "front_desk_24h": "24-hour front desk",
          "power_backup": "Power backup",
          "lift": "Lift",
          "ac": "Air conditioning",
          "spa": "Spa",
          "gym": "Fitness centre",
          "airport_shuttle": "Airport transfer",
          "laundry": "Laundry",
          "doctor_on_call": "Doctor on call",
          "travel_desk": "Travel desk",
          "kids_play": "Kids play area",
          "banquet": "Banquet hall",
          "conference": "Conference room",
          "garden": "Garden",
          "bonfire": "Bonfire",
          "beach_access": "Beach access",
          "pet_friendly": "Pets allowed",
          "wheelchair": "Wheelchair accessible",
          "ev_charging": "EV charging",
          "cctv": "CCTV",
          "breakfast": "Breakfast available",
          "veg_only": "Pure veg kitchen"
        },
        "room": {
          "ac": "Air conditioning",
          "tv": "TV",
          "wifi": "Wi-Fi",
          "kettle": "Tea / coffee maker",
          "minibar": "Minibar",
          "safe": "In-room safe",
          "heater": "Room heater",
          "geyser": "Hot water",
          "bathtub": "Bathtub",
          "balcony": "Balcony",
          "work_desk": "Work desk",
          "wardrobe": "Wardrobe",
          "toiletries": "Toiletries",
          "hair_dryer": "Hair dryer",
          "iron": "Iron",
          "fridge": "Fridge",
          "sofa": "Sofa",
          "kitchenette": "Kitchenette",
          "private_pool": "Private pool",
          "jacuzzi": "Jacuzzi",
          "sound_proof": "Soundproof"
        }
      },
      "mealPlans": {
        "EP": "Room only (EP)",
        "CP": "Breakfast included (CP)",
        "MAP": "Breakfast + lunch or dinner (MAP)",
        "AP": "All meals (AP)",
        "AI": "All inclusive"
      },
      "roomCategories": {
        "standard": "Standard",
        "deluxe": "Deluxe",
        "super-deluxe": "Super Deluxe",
        "premium": "Premium",
        "executive": "Executive",
        "club": "Club",
        "suite": "Suite",
        "family-room": "Family Room",
        "cottage": "Cottage",
        "villa": "Villa",
        "tent": "Luxury Tent",
        "dormitory": "Dormitory"
      },
      "bedTypes": {
        "king": "King bed",
        "queen": "Queen bed",
        "double": "Double bed",
        "twin": "Twin beds",
        "single": "Single bed",
        "bunk": "Bunk beds",
        "sofa": "Sofa bed"
      },
      "roomViews": {
        "valley": "Valley view",
        "mountain": "Mountain view",
        "sea": "Sea view",
        "lake": "Lake view",
        "river": "River view",
        "garden": "Garden view",
        "pool": "Pool view",
        "city": "City view",
        "forest": "Forest view",
        "courtyard": "Courtyard view",
        "none": "No view"
      },
      "starRatings": [
        1,
        2,
        3,
        4,
        5
      ],
      "coupons": {
        "enabled": true,
        "types": {
          "percent": "Percentage discount",
          "fixed_cart": "Fixed cart discount",
          "fixed_package": "Fixed discount per traveller / guest",
          "fixed_night": "Fixed discount per room-night (hotels)"
        }
      }
    }
  },
  "hotels.search#homestay-villa": {
    "data": [
      {
        "id": 7,
        "slug": "apple-orchard-homestay",
        "name": "Apple Orchard Homestay",
        "propertyType": "homestay-villa",
        "propertyTypeLabel": "Homestay & Villa",
        "starRating": 3,
        "featured": false,
        "categories": [
          {
            "id": 22,
            "name": "Budget",
            "slug": "budget-1",
            "kind": "class"
          }
        ],
        "location": {
          "id": 28,
          "name": "Old Manali",
          "slug": "old-manali-4",
          "path": "India › Himachal Pradesh › Manali › Old Manali"
        },
        "address": {
          "line": "Demo Lane, Manali",
          "city": "Manali",
          "state": "Himachal Pradesh",
          "postcode": "175131",
          "country": "IN"
        },
        "geo": {
          "lat": 32.2532,
          "lng": 77.1812
        },
        "shortDescription": "A family-run homestay in an apple orchard, with home-cooked Himachali meals.",
        "highlights": [
          "Home-cooked meals",
          "Orchard walks",
          "Host family on site"
        ],
        "coverImage": {
          "id": 26,
          "url": "/uploads/dummy/dummy-homestay1-b87a75.jpg",
          "alt": "Apple Orchard Homestay (demo image)",
          "width": 1600,
          "height": 1000,
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-homestay1-b87a75.webp",
              "width": 245,
              "height": 156,
              "size": 2650,
              "mime": "image/webp",
              "ext": ".webp",
              "label": "Thumbnail",
              "srcset": false
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-homestay1-b87a75.webp",
              "width": 500,
              "height": 313,
              "size": 4942,
              "mime": "image/webp",
              "ext": ".webp",
              "label": "Small",
              "srcset": true
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-homestay1-b87a75.webp",
              "width": 750,
              "height": 469,
              "size": 7392,
              "mime": "image/webp",
              "ext": ".webp",
              "label": "Medium",
              "srcset": true
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-homestay1-b87a75.webp",
              "width": 1000,
              "height": 625,
              "size": 9612,
              "mime": "image/webp",
              "ext": ".webp",
              "label": "Large",
              "srcset": true
            }
          }
        },
        "rating": {
          "average": 4,
          "count": 1
        },
        "amenities": [
          {
            "key": "wifi",
            "label": "Free Wi-Fi"
          }
        ],
        "checkInTime": "12:00",
        "checkOutTime": "10:00",
        "fromPrice": {
          "perNight": 2520,
          "perNightSplit": {
            "price": 2400,
            "tax": 120,
            "total": 2520
          },
          "total": 5040,
          "totalSplit": {
            "price": 4800,
            "tax": 240,
            "total": 5040
          },
          "roomType": "Orchard Room",
          "ratePlan": "Room only",
          "currency": "INR",
          "taxesIncluded": true
        },
        "onSale": true,
        "activeSale": {
          "price": 2400,
          "startDate": "2026-12-19",
          "endDate": "2026-12-20",
          "offer": "Weekend flash sale",
          "badge": "Flash sale",
          "endsAt": "2026-12-19T23:59",
          "minNights": 1,
          "roomType": "Orchard Room",
          "ratePlan": "Room only",
          "regularPrice": 3000
        },
        "sales": [
          {
            "price": 2400,
            "startDate": "2026-12-19",
            "endDate": "2026-12-20",
            "status": "running",
            "offer": "Weekend flash sale"
          }
        ],
        "percentageOfSales": 20,
        "salesPriceSplit": {
          "price": 2400,
          "tax": 120,
          "total": 2520,
          "taxRate": 5
        },
        "stayPackages": []
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 10,
        "total": 3,
        "pageCount": 1
      },
      "dates": {
        "checkIn": "2027-01-30",
        "checkOut": "2027-02-01",
        "nights": 2
      }
    }
  },
  "hotels.detail#homestay-villa": {
    "data": {
      "id": 7,
      "slug": "apple-orchard-homestay",
      "name": "Apple Orchard Homestay",
      "propertyType": "homestay-villa",
      "propertyTypeLabel": "Homestay & Villa",
      "starRating": 3,
      "featured": false,
      "categories": [
        {
          "id": 22,
          "name": "Budget",
          "slug": "budget-1",
          "kind": "class"
        }
      ],
      "location": {
        "id": 28,
        "name": "Old Manali",
        "slug": "old-manali-4",
        "path": "India › Himachal Pradesh › Manali › Old Manali"
      },
      "address": {
        "line": "Demo Lane, Manali",
        "city": "Manali",
        "state": "Himachal Pradesh",
        "postcode": "175131",
        "country": "IN"
      },
      "geo": {
        "lat": 32.2532,
        "lng": 77.1812
      },
      "shortDescription": "A family-run homestay in an apple orchard, with home-cooked Himachali meals.",
      "highlights": [
        "Home-cooked meals",
        "Orchard walks",
        "Host family on site"
      ],
      "coverImage": {
        "id": 26,
        "url": "/uploads/dummy/dummy-homestay1-b87a75.jpg",
        "alt": "Apple Orchard Homestay (demo image)",
        "width": 1600,
        "height": 1000,
        "formats": {
          "thumbnail": {
            "url": "/uploads/dummy/formats/thumbnail_dummy-homestay1-b87a75.webp",
            "width": 245,
            "height": 156,
            "size": 2650,
            "mime": "image/webp",
            "ext": ".webp",
            "label": "Thumbnail",
            "srcset": false
          },
          "small": {
            "url": "/uploads/dummy/formats/small_dummy-homestay1-b87a75.webp",
            "width": 500,
            "height": 313,
            "size": 4942,
            "mime": "image/webp",
            "ext": ".webp",
            "label": "Small",
            "srcset": true
          },
          "medium": {
            "url": "/uploads/dummy/formats/medium_dummy-homestay1-b87a75.webp",
            "width": 750,
            "height": 469,
            "size": 7392,
            "mime": "image/webp",
            "ext": ".webp",
            "label": "Medium",
            "srcset": true
          },
          "large": {
            "url": "/uploads/dummy/formats/large_dummy-homestay1-b87a75.webp",
            "width": 1000,
            "height": 625,
            "size": 9612,
            "mime": "image/webp",
            "ext": ".webp",
            "label": "Large",
            "srcset": true
          }
        }
      },
      "rating": {
        "average": 4,
        "count": 1
      },
      "amenities": [
        {
          "key": "wifi",
          "label": "Free Wi-Fi"
        }
      ],
      "checkInTime": "12:00",
      "checkOutTime": "10:00",
      "fromPrice": {
        "perNight": 2200,
        "perNightSplit": {
          "price": 2200,
          "tax": 110,
          "total": 2310,
          "taxRate": 5
        },
        "currency": "INR",
        "taxesIncluded": false
      },
      "onSale": false,
      "activeSale": null,
      "sales": [],
      "percentageOfSales": null,
      "salesPriceSplit": null,
      "stayPackages": [],
      "entryId": 1,
      "details": {
        "id": 1,
        "name": "Apple Orchard Homestay",
        "slug": "apple-orchard-homestay",
        "star_rating": 3,
        "categories": [
          {
            "id": 1,
            "name": "Budget",
            "slug": "budget",
            "kind": "Hotel class",
            "level": 1,
            "full_path": "Budget",
            "sort_order": 10,
            "short_description": "Hotel class: Budget.",
            "description": null,
            "status": "published",
            "publishedAt": "2026-12-12T13:17:42.000Z",
            "isFeatured": false,
            "createdAt": "2026-12-12T13:17:42.000Z",
            "updatedAt": "2026-12-12T13:17:42.000Z"
          }
        ],
        "homestay_location": {
          "id": 4,
          "name": "Old Manali",
          "slug": "old-manali",
          "kind": "Area / locality",
          "level": 4,
          "full_path": "India › Himachal Pradesh › Manali › Old Manali",
          "sort_order": 0,
          "short_description": "Homestays & villas in Old Manali.",
          "description": null,
          "status": "published",
          "publishedAt": "2026-12-12T13:17:43.000Z",
          "isFeatured": false,
          "createdAt": "2026-12-12T13:17:43.000Z",
          "updatedAt": "2026-12-12T13:17:43.000Z"
        },
        "short_description": "A family-run homestay in an apple orchard, with home-cooked Himachali meals.",
        "description": "<p>A family-run homestay in an apple orchard, with home-cooked Himachali meals.</p><p>Home-cooked meals · Orchard walks · Host family on site.</p><p><em>Demo homestay.</em></p>",
        "cover_image": {
          "id": 26,
          "name": "homestay1.jpg",
          "alternativeText": "Apple Orchard Homestay (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 41789,
          "url": "/uploads/dummy/dummy-homestay1-b87a75.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-homestay1-b87a75.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:36.000Z",
          "updatedAt": "2026-12-12T13:17:36.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-homestay1-b87a75.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay1-b87a75.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-homestay1-b87a75.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay1-b87a75.webp",
              "width": 245,
              "height": 156,
              "size": 2650,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-homestay1-b87a75.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay1-b87a75.webp",
              "width": 500,
              "height": 313,
              "size": 4942,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-homestay1-b87a75.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-homestay1-b87a75.webp",
              "width": 750,
              "height": 469,
              "size": 7392,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-homestay1-b87a75.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-homestay1-b87a75.webp",
              "width": 1000,
              "height": 625,
              "size": 9612,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay1-b87a75.webp 500w,…",
          "focalPoint": null
        },
        "gallery": [
          {
            "id": 26,
            "name": "homestay1.jpg",
            "alternativeText": "Apple Orchard Homestay (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 41789,
            "url": "/uploads/dummy/dummy-homestay1-b87a75.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-homestay1-b87a75.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:36.000Z",
            "updatedAt": "2026-12-12T13:17:36.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-homestay1-b87a75.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay1-b87a75.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-homestay1-b87a75.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay1-b87a75.webp",
                "width": 245,
                "height": 156,
                "size": 2650,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-homestay1-b87a75.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay1-b87a75.webp",
                "width": 500,
                "height": 313,
                "size": 4942,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-homestay1-b87a75.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-homestay1-b87a75.webp",
                "width": 750,
                "height": 469,
                "size": 7392,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-homestay1-b87a75.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-homestay1-b87a75.webp",
                "width": 1000,
                "height": 625,
                "size": 9612,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay1-b87a75.webp 500w,…",
            "focalPoint": null
          }
        ],
        "rooms": [
          {
            "name": "Orchard Room",
            "category": "Standard",
            "bed_type": "Double bed",
            "beds": 1,
            "view": "Garden view",
            "size_sqft": null,
            "description": "Orchard Room — A family-run homestay in an apple orchard, with home-cooked Himachali meals.",
            "smoking": false,
            "active": true,
            "inventory": {
              "total_rooms": 3,
              "room_numbers": null,
              "base_occupancy": 2,
              "max_adults": 3,
              "max_children": 2,
              "max_occupancy": 4,
              "extra_adult_price": 800,
              "extra_child_price": 400,
              "overbook_limit": null
            },
            "media": {
              "photos": [
                {
                  "id": 29,
                  "name": "room.jpg",
                  "alternativeText": "Deluxe Room (demo image)",
                  "caption": null,
                  "width": 1600,
                  "height": 1000,
                  "mime": "image/jpeg",
                  "ext": ".jpg",
                  "size": 27554,
                  "url": "/uploads/dummy/dummy-room-01e570.jpg",
                  "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                  "folderId": null,
                  "kind": "image",
                  "createdAt": "2026-12-12T13:17:36.000Z",
                  "updatedAt": "2026-12-12T13:17:36.000Z",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-room-01e570.jpg",
                  "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                  "formats": {
                    "thumbnail": {
                      "url": "/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                      "width": 245,
                      "height": 156,
                      "size": 1110,
                      "mime": "image/webp",
                      "label": "Thumbnail"
                    },
                    "small": {
                      "url": "/uploads/dummy/formats/small_dummy-room-01e570.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-room-01e570.webp",
                      "width": 500,
                      "height": 313,
                      "size": 2190,
                      "mime": "image/webp",
                      "label": "Small"
                    },
                    "medium": {
                      "url": "/uploads/dummy/formats/medium_dummy-room-01e570.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-room-01e570.webp",
                      "width": 750,
                      "height": 469,
                      "size": 3544,
                      "mime": "image/webp",
                      "label": "Medium"
                    },
                    "large": {
                      "url": "/uploads/dummy/formats/large_dummy-room-01e570.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-room-01e570.webp",
                      "width": 1000,
                      "height": 625,
                      "size": 4852,
                      "mime": "image/webp",
                      "label": "Large"
                    }
                  },
                  "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-room-01e570.webp 500w, https://cms.example.com/uploads/dummy/formats/medium_dummy-room-01e570.webp…",
                  "focalPoint": null
                }
              ],
              "amenities": [
                "Wi-Fi",
                "Hot water"
              ]
            },
            "rate_plans": [
              {
                "name": "Room only",
                "meal_plan": "Room only (EP)",
                "ac_type": "Non AC",
                "base_rate": 2200,
                "weekend_rate": 2600,
                "weekend_days": [
                  "Fri",
                  "Sat"
                ],
                "date_prices": [],
                "payment": "Pay at the hotel (no prepayment)",
                "deposit_percent": null,
                "refundable": true,
                "free_cancel_days": 3,
                "cancel_fee_percent": 100,
                "min_stay": 1,
                "max_stay": null,
                "min_advance_days": 0,
                "max_advance_days": null,
                "active": true,
                "rate_plan_id": 21
              }
            ],
            "room_id": 11
          }
        ],
        "location": {
          "address": "Demo Lane, Manali",
          "landmark": null,
          "city": "Manali",
          "state": "Himachal Pradesh",
          "postcode": "175131",
          "country": "IN",
          "latitude": 32.2532,
          "longitude": 77.1812,
          "map_url": null
        },
        "contact": {
          "phone": "+91 90000 12001",
          "whatsapp": null,
          "email": "host.manali@example.com",
          "website": null,
          "gstin": null
        },
        "policies": {
          "check_in_time": "12:00:00",
          "check_out_time": "10:00:00",
          "child_max_age": 10,
          "cancellation_policy": "Free cancellation up to 3 days before check-in.",
          "children_policy": null,
          "id_proof": "Government photo ID for every adult.",
          "pets_policy": null,
          "other_rules": null,
          "couple_friendly": true,
          "local_id_allowed": true,
          "smoking_allowed": false
        },
        "amenities": {
          "hotel_amenities": [
            "Free Wi-Fi",
            "Free parking",
            "Power backup"
          ],
          "other_amenities": "Home-cooked meals on request"
        },
        "highlights": [
          {
            "text": "Home-cooked meals"
          }
        ],
        "nearby": [
          {
            "name": "Old Manali Market",
            "type": "Market",
            "distance_km": 0.8
          }
        ],
        "seo": {
          "meta_title": "Apple Orchard Homestay | Trip Quickly",
          "meta_description": "A family-run homestay in an apple orchard, with home-cooked Himachali meals.",
          "keywords": null,
          "canonical_url": null,
          "og_image": {
            "id": 26,
            "name": "homestay1.jpg",
            "alternativeText": "Apple Orchard Homestay (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 41789,
            "url": "/uploads/dummy/dummy-homestay1-b87a75.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-homestay1-b87a75.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:36.000Z",
            "updatedAt": "2026-12-12T13:17:36.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-homestay1-b87a75.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay1-b87a75.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-homestay1-b87a75.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay1-b87a75.webp",
                "width": 245,
                "height": 156,
                "size": 2650,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-homestay1-b87a75.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay1-b87a75.webp",
                "width": 500,
                "height": 313,
                "size": 4942,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-homestay1-b87a75.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-homestay1-b87a75.webp",
                "width": 750,
                "height": 469,
                "size": 7392,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-homestay1-b87a75.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-homestay1-b87a75.webp",
                "width": 1000,
                "height": 625,
                "size": 9612,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay1-b87a75.webp 500w,…",
            "focalPoint": null
          },
          "no_index": false
        },
        "stay_packages": null,
        "author": {
          "id": 3,
          "firstname": "Diya",
          "lastname": "Kapoor",
          "username": null
        },
        "status": "published",
        "publishedAt": "2026-12-12T13:17:43.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:43.000Z",
        "updatedAt": "2026-12-12T13:17:43.000Z"
      },
      "description": "<p>A family-run homestay in an apple orchard, with home-cooked Himachali meals.</p><p>Home-cooked meals · Orchard walks · Host family on site.</p><p><em>Demo homestay.</em></p>",
      "gallery": [
        {
          "id": 26,
          "url": "/uploads/dummy/dummy-homestay1-b87a75.jpg",
          "alt": "Apple Orchard Homestay (demo image)",
          "width": 1600,
          "height": 1000,
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-homestay1-b87a75.webp",
              "width": 245,
              "height": 156,
              "size": 2650,
              "mime": "image/webp",
              "ext": ".webp",
              "label": "Thumbnail",
              "srcset": false
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-homestay1-b87a75.webp",
              "width": 500,
              "height": 313,
              "size": 4942,
              "mime": "image/webp",
              "ext": ".webp",
              "label": "Small",
              "srcset": true
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-homestay1-b87a75.webp",
              "width": 750,
              "height": 469,
              "size": 7392,
              "mime": "image/webp",
              "ext": ".webp",
              "label": "Medium",
              "srcset": true
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-homestay1-b87a75.webp",
              "width": 1000,
              "height": 625,
              "size": 9612,
              "mime": "image/webp",
              "ext": ".webp",
              "label": "Large",
              "srcset": true
            }
          }
        }
      ],
      "contact": {
        "phone": "+91 90000 12001",
        "email": "host.manali@example.com"
      },
      "policies": {
        "cancellation": "Free cancellation up to 3 days before check-in.",
        "children": null,
        "pets": null,
        "idProof": "Government photo ID for every adult.",
        "other": null,
        "coupleFriendly": true,
        "smokingAllowed": false,
        "localIdAllowed": true,
        "childMaxAge": 10,
        "childFreeAge": 5
      },
      "rooms": [
        {
          "id": 11,
          "name": "Orchard Room",
          "category": "standard",
          "categoryLabel": "Standard",
          "description": "Orchard Room — A family-run homestay in an apple orchard, with home-cooked Himachali meals.",
          "bed": {
            "type": "double",
            "label": "Double bed",
            "count": 1
          },
          "sizeSqft": null,
          "view": "garden",
          "viewLabel": "Garden view",
          "occupancy": {
            "base": 2,
            "maxAdults": 3,
            "maxChildren": 2,
            "max": 4
          },
          "extraAdultPrice": 800,
          "extraChildPrice": 400,
          "smoking": false,
          "amenities": [
            {
              "key": "wifi",
              "label": "Wi-Fi"
            }
          ],
          "images": [
            {
              "id": 29,
              "url": "/uploads/dummy/dummy-room-01e570.jpg",
              "alt": "Deluxe Room (demo image)",
              "width": 1600,
              "height": 1000,
              "formats": {
                "thumbnail": {
                  "url": "/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                  "width": 245,
                  "height": 156,
                  "size": 1110,
                  "mime": "image/webp",
                  "ext": ".webp",
                  "label": "Thumbnail",
                  "srcset": false
                },
                "small": {
                  "url": "/uploads/dummy/formats/small_dummy-room-01e570.webp",
                  "width": 500,
                  "height": 313,
                  "size": 2190,
                  "mime": "image/webp",
                  "ext": ".webp",
                  "label": "Small",
                  "srcset": true
                },
                "medium": {
                  "url": "/uploads/dummy/formats/medium_dummy-room-01e570.webp",
                  "width": 750,
                  "height": 469,
                  "size": 3544,
                  "mime": "image/webp",
                  "ext": ".webp",
                  "label": "Medium",
                  "srcset": true
                },
                "large": {
                  "url": "/uploads/dummy/formats/large_dummy-room-01e570.webp",
                  "width": 1000,
                  "height": 625,
                  "size": 4852,
                  "mime": "image/webp",
                  "ext": ".webp",
                  "label": "Large",
                  "srcset": true
                }
              }
            }
          ],
          "roomsLeft": 3,
          "offers": [
            {
              "ratePlanId": 21,
              "name": "Room only",
              "mealPlan": "EP",
              "mealPlanLabel": "Room only (EP)",
              "acType": "non_ac",
              "acTypeLabel": "Non AC",
              "refundable": true,
              "freeCancelDays": 3,
              "payment": "at_hotel",
              "paymentLabel": "Pay at the hotel (no prepayment)",
              "depositPercent": null,
              "minStay": 1,
              "fromPerNight": 2200,
              "available": true,
              "reasons": [],
              "offer": null,
              "savings": 0,
              "festival": null,
              "total": 5040,
              "totalSplit": {
                "price": 4800,
                "tax": 240,
                "total": 5040
              },
              "perNight": 2520,
              "perNightSplit": {
                "price": 2400,
                "tax": 120,
                "total": 2520
              },
              "taxes": 240,
              "payNow": 0,
              "cancellationPolicy": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…",
              "freeCancellationUntil": "2027-01-29"
            }
          ]
        }
      ],
      "dates": {
        "checkIn": "2027-01-30",
        "checkOut": "2027-02-01",
        "nights": 2,
        "adults": 2,
        "children": 0
      },
      "reviews": [
        {
          "id": 13,
          "name": "Rohan Gupta",
          "rating": 4,
          "ratings": {},
          "title": "Value for money",
          "body": "Good hotels for the price. Breakfast could have more variety, everything else was excellent.",
          "tripType": null,
          "travelDate": "2026-11",
          "verified": true,
          "reply": null,
          "repliedAt": null,
          "createdAt": "2026-12-12T13:17:50.000Z",
          "date": "2026-12-12T13:17:50.000Z"
        }
      ],
      "reviewSummary": {
        "count": 1,
        "average": 4,
        "stars": {
          "1": 0,
          "2": 0,
          "3": 0,
          "4": 1,
          "5": 0
        },
        "parts": []
      }
    }
  },
  "hotels.availability#homestay-villa": {
    "data": {
      "hotel": {
        "id": 7,
        "slug": "apple-orchard-homestay",
        "name": "Apple Orchard Homestay"
      },
      "dates": {
        "checkIn": "2027-01-30",
        "checkOut": "2027-02-01",
        "nights": 2,
        "adults": 2,
        "children": 0
      },
      "rooms": [
        {
          "id": 11,
          "name": "Orchard Room",
          "roomsLeft": 3,
          "occupancy": {
            "base": 2,
            "maxAdults": 3,
            "maxChildren": 2,
            "max": 4
          },
          "offers": [
            {
              "ratePlanId": 21,
              "name": "Room only",
              "mealPlan": "EP",
              "mealPlanLabel": "Room only (EP)",
              "acType": "non_ac",
              "acTypeLabel": "Non AC",
              "refundable": true,
              "freeCancelDays": 3,
              "payment": "at_hotel",
              "paymentLabel": "Pay at the hotel (no prepayment)",
              "depositPercent": null,
              "minStay": 1,
              "fromPerNight": 2200,
              "available": true,
              "reasons": [],
              "offer": null,
              "savings": 0,
              "festival": null,
              "total": 5040,
              "totalSplit": {
                "price": 4800,
                "tax": 240,
                "total": 5040
              },
              "perNight": 2520,
              "perNightSplit": {
                "price": 2400,
                "tax": 120,
                "total": 2520
              },
              "taxes": 240,
              "payNow": 0,
              "cancellationPolicy": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…",
              "freeCancellationUntil": "2027-01-29"
            }
          ]
        }
      ]
    }
  },
  "hotels.offers#homestay-villa": {
    "data": [
      {
        "id": 2,
        "kind": "festival",
        "name": "Long weekend — homestays (demo)",
        "badge": "Festive",
        "allHotels": true,
        "roomTypeIds": [],
        "ratePlanIds": [],
        "roomCategories": [],
        "mealPlans": [],
        "status": "upcoming",
        "stayFrom": "2027-01-06",
        "stayTo": "2027-01-21",
        "weekdays": [],
        "change": {
          "mode": "increase_percent",
          "value": 15
        }
      }
    ],
    "meta": {
      "now": "2026-12-16T14:59:32.460Z",
      "timezone": "Asia/Kolkata"
    }
  },
  "hotels.reviews#homestay-villa": {
    "data": [
      {
        "id": 13,
        "name": "Rohan Gupta",
        "rating": 4,
        "ratings": {},
        "title": "Value for money",
        "body": "Good hotels for the price. Breakfast could have more variety, everything else was excellent.",
        "tripType": null,
        "travelDate": "2026-11",
        "verified": true,
        "reply": null,
        "repliedAt": null,
        "createdAt": "2026-12-12T13:17:50.000Z",
        "date": "2026-12-12T13:17:50.000Z"
      }
    ],
    "meta": {
      "summary": {
        "count": 1,
        "average": 4,
        "stars": {
          "1": 0,
          "2": 0,
          "3": 0,
          "4": 1,
          "5": 0
        },
        "parts": []
      },
      "pagination": {
        "page": 1,
        "perPage": 20,
        "total": 1,
        "pageCount": 1
      },
      "rating": {
        "average": 4,
        "count": 1
      }
    }
  },
  "hotels.quote#homestay-villa": {
    "data": {
      "ok": true,
      "errors": {},
      "hotel": {
        "id": 7,
        "name": "Apple Orchard Homestay",
        "slug": "apple-orchard-homestay",
        "checkInTime": "12:00",
        "checkOutTime": "10:00"
      },
      "checkIn": "2027-01-30",
      "checkOut": "2027-02-01",
      "nights": 2,
      "currency": "INR",
      "pricesIncludeTax": false,
      "rooms": [
        {
          "roomTypeId": 11,
          "roomType": "Orchard Room",
          "ratePlanId": 22,
          "ratePlan": "With breakfast",
          "mealPlan": "CP",
          "adults": 2,
          "children": 0,
          "nightly": [
            {
              "date": "2027-01-30",
              "regularRate": 2600,
              "rate": 2600,
              "extraGuests": 0,
              "total": 2600,
              "totalSplit": {
                "price": 2600,
                "tax": 130,
                "total": 2730,
                "taxRate": 5
              },
              "festival": null,
              "offer": null,
              "priceChange": null
            }
          ],
          "priceChange": null,
          "offer": null,
          "subtotal": 5200,
          "discount": 0,
          "tax": 260,
          "total": 5460,
          "beforeTax": 5200,
          "payNow": 5460,
          "errors": []
        }
      ],
      "coupon": null,
      "totals": {
        "subtotal": 5200,
        "discount": 0,
        "tax": 260,
        "total": 5460,
        "rooms": 5200,
        "extras": 0,
        "taxIncluded": 0,
        "subtotalInclTax": 5200,
        "discountInclTax": 0
      },
      "taxes": [
        {
          "label": "GST 5%",
          "rate": 5,
          "amount": 260
        }
      ],
      "payNow": 5460,
      "payAtHotel": 0,
      "payMode": "online",
      "payModes": [
        {
          "id": "online",
          "label": "Pay online now (Razorpay)"
        }
      ],
      "savings": 0,
      "notices": [],
      "cancellationPolicy": {
        "refundable": true,
        "slabs": [
          {
            "fromDays": 1,
            "percent": 0
          }
        ],
        "freeCancellationUntil": "2027-01-29",
        "refundTo": "wallet",
        "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
      },
      "stayPackages": [],
      "availableStayPackages": [],
      "paymentMethods": [
        {
          "id": "razorpay",
          "title": "Razorpay"
        }
      ]
    }
  },
  "hotels.book#homestay-villa": {
    "data": {
      "booking": {
        "number": "HV-1040",
        "key": "hb_…",
        "status": "pending",
        "statusLabel": "Pending",
        "paymentStatus": "unpaid",
        "hotel": {
          "id": 7,
          "name": "Apple Orchard Homestay",
          "propertyType": "homestay-villa",
          "propertyTypeLabel": "Homestay & Villa"
        },
        "checkIn": "2027-01-30",
        "checkOut": "2027-02-01",
        "nights": 2,
        "adults": 2,
        "children": 0,
        "guest": {
          "name": "Ravi Kumar",
          "email": "ravi@example.com",
          "phone": "+91 98765 43210",
          "whatsappSame": true,
          "whatsapp": null
        },
        "guests": [
          {
            "name": "Ravi Kumar",
            "age": 34
          }
        ],
        "specialRequests": null,
        "arrivalTime": null,
        "rooms": [
          {
            "roomType": "Orchard Room",
            "ratePlan": "With breakfast",
            "mealPlan": "CP",
            "adults": 2,
            "children": 0,
            "total": 5460,
            "tax": 260,
            "beforeTax": 5200,
            "roomNumber": null
          }
        ],
        "currency": "INR",
        "subtotal": 5200,
        "discount": 0,
        "tax": 260,
        "total": 5460,
        "taxIncluded": 0,
        "subtotalInclTax": 5200,
        "discountInclTax": 0,
        "amountPaid": 0,
        "refunded": 0,
        "balance": 5460,
        "payNow": 5460,
        "paymentMethod": "Razorpay",
        "cancellation": {
          "canCancel": true,
          "days": 45,
          "percent": 0,
          "paid": 0,
          "fee": 0,
          "refund": 0,
          "due": 0,
          "refundTo": "wallet",
          "policy": {
            "refundable": true,
            "slabs": [
              {
                "fromDays": 1,
                "percent": 0
              }
            ],
            "freeCancellationUntil": "2027-01-29",
            "refundTo": "wallet",
            "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
          },
          "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
        },
        "createdAt": "2026-12-16T14:59:32.559Z",
        "payOnline": {
          "canPay": false,
          "balance": 5460,
          "url": null,
          "message": "Please finish the payment started when you booked."
        },
        "invoice": {
          "available": false,
          "number": null,
          "issuedAt": null,
          "url": null
        },
        "wallet": {
          "key": "wlt_…",
          "balance": 4000
        }
      },
      "payment": {
        "method": "razorpay",
        "required": true,
        "amount": 5460,
        "razorpay": {
          "keyId": "rzp_test_…",
          "orderId": "order_…",
          "amount": 546000,
          "currency": "INR",
          "name": "Trip Quickly",
          "description": "Apple Orchard Homestay · HV-1040",
          "prefill": {
            "name": "Ravi Kumar",
            "email": "ravi@example.com",
            "contact": "+919876543210"
          }
        }
      }
    }
  },
  "hotels.booking.verify#homestay-villa": {
    "data": {
      "number": "HV-1040",
      "key": "hb_…",
      "status": "confirmed",
      "statusLabel": "Confirmed",
      "paymentStatus": "paid",
      "hotel": {
        "id": 7,
        "name": "Apple Orchard Homestay",
        "propertyType": "homestay-villa",
        "propertyTypeLabel": "Homestay & Villa"
      },
      "checkIn": "2027-01-30",
      "checkOut": "2027-02-01",
      "nights": 2,
      "adults": 2,
      "children": 0,
      "guest": {
        "name": "Ravi Kumar",
        "email": "ravi@example.com",
        "phone": "+91 98765 43210",
        "whatsappSame": true,
        "whatsapp": null
      },
      "guests": [
        {
          "name": "Ravi Kumar",
          "age": 34
        }
      ],
      "specialRequests": null,
      "arrivalTime": null,
      "rooms": [
        {
          "roomType": "Orchard Room",
          "ratePlan": "With breakfast",
          "mealPlan": "CP",
          "adults": 2,
          "children": 0,
          "total": 5460,
          "tax": 260,
          "beforeTax": 5200,
          "roomNumber": null
        }
      ],
      "currency": "INR",
      "subtotal": 5200,
      "discount": 0,
      "tax": 260,
      "total": 5460,
      "taxIncluded": 0,
      "subtotalInclTax": 5200,
      "discountInclTax": 0,
      "amountPaid": 5460,
      "refunded": 0,
      "balance": 0,
      "payNow": 5460,
      "paymentMethod": "Razorpay",
      "cancellation": {
        "canCancel": true,
        "days": 45,
        "percent": 0,
        "paid": 5460,
        "fee": 0,
        "refund": 5460,
        "due": 0,
        "refundTo": "wallet",
        "policy": {
          "refundable": true,
          "slabs": [
            {
              "fromDays": 1,
              "percent": 0
            }
          ],
          "freeCancellationUntil": "2027-01-29",
          "refundTo": "wallet",
          "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
        },
        "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
      },
      "createdAt": "2026-12-16T14:59:32.000Z",
      "payOnline": {
        "canPay": false,
        "balance": 0,
        "url": null,
        "message": "Nothing is due on this booking."
      },
      "invoice": {
        "available": true,
        "number": null,
        "issuedAt": null,
        "url": "/api/hotels/bookings/hb_…/invoice"
      },
      "wallet": {
        "key": "wlt_…",
        "balance": 4000
      }
    }
  },
  "hotels.booking#homestay-villa": {
    "data": {
      "number": "HV-1040",
      "key": "hb_…",
      "status": "confirmed",
      "statusLabel": "Confirmed",
      "paymentStatus": "paid",
      "hotel": {
        "id": 7,
        "name": "Apple Orchard Homestay",
        "propertyType": "homestay-villa",
        "propertyTypeLabel": "Homestay & Villa"
      },
      "checkIn": "2027-01-30",
      "checkOut": "2027-02-01",
      "nights": 2,
      "adults": 2,
      "children": 0,
      "guest": {
        "name": "Ravi Kumar",
        "email": "ravi@example.com",
        "phone": "+91 98765 43210",
        "whatsappSame": true,
        "whatsapp": null
      },
      "guests": [
        {
          "name": "Ravi Kumar",
          "age": 34
        }
      ],
      "specialRequests": null,
      "arrivalTime": null,
      "rooms": [
        {
          "roomType": "Orchard Room",
          "ratePlan": "With breakfast",
          "mealPlan": "CP",
          "adults": 2,
          "children": 0,
          "total": 5460,
          "tax": 260,
          "beforeTax": 5200,
          "roomNumber": null
        }
      ],
      "currency": "INR",
      "subtotal": 5200,
      "discount": 0,
      "tax": 260,
      "total": 5460,
      "taxIncluded": 0,
      "subtotalInclTax": 5200,
      "discountInclTax": 0,
      "amountPaid": 5460,
      "refunded": 0,
      "balance": 0,
      "payNow": 5460,
      "paymentMethod": "Razorpay",
      "cancellation": {
        "canCancel": true,
        "days": 45,
        "percent": 0,
        "paid": 5460,
        "fee": 0,
        "refund": 5460,
        "due": 0,
        "refundTo": "wallet",
        "policy": {
          "refundable": true,
          "slabs": [
            {
              "fromDays": 1,
              "percent": 0
            }
          ],
          "freeCancellationUntil": "2027-01-29",
          "refundTo": "wallet",
          "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
        },
        "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
      },
      "createdAt": "2026-12-16T14:59:32.000Z",
      "payOnline": {
        "canPay": false,
        "balance": 0,
        "url": null,
        "message": "Nothing is due on this booking."
      },
      "invoice": {
        "available": true,
        "number": null,
        "issuedAt": null,
        "url": "/api/hotels/bookings/hb_…/invoice"
      },
      "wallet": {
        "key": "wlt_…",
        "balance": 4000
      }
    }
  },
  "hotels.booking.pay#homestay-villa": {
    "data": {
      "payment": {
        "provider": "razorpay",
        "keyId": "rzp_test_…",
        "razorpayOrderId": "order_…",
        "amount": 504000,
        "currency": "INR",
        "name": "Trip Quickly",
        "description": "Apple Orchard Homestay · HV-1041 · balance",
        "prefill": {
          "name": "Ravi Kumar",
          "email": "ravi@example.com",
          "contact": "+91 98765 43210"
        },
        "verifyUrl": "/api/hotels/bookings/hb_…/razorpay/verify"
      },
      "booking": {
        "number": "HV-1041",
        "key": "hb_…",
        "status": "confirmed",
        "statusLabel": "Confirmed",
        "paymentStatus": "unpaid",
        "hotel": {
          "id": 7,
          "name": "Apple Orchard Homestay",
          "propertyType": "homestay-villa",
          "propertyTypeLabel": "Homestay & Villa"
        },
        "checkIn": "2027-02-04",
        "checkOut": "2027-02-06",
        "nights": 2,
        "adults": 2,
        "children": 0,
        "guest": {
          "name": "Ravi Kumar",
          "email": "ravi@example.com",
          "phone": "+91 98765 43210",
          "whatsappSame": true,
          "whatsapp": null
        },
        "guests": [
          {
            "name": "Ravi Kumar",
            "age": 34
          }
        ],
        "specialRequests": null,
        "arrivalTime": null,
        "rooms": [
          {
            "roomType": "Orchard Room",
            "ratePlan": "Room only",
            "mealPlan": "EP",
            "adults": 2,
            "children": 0,
            "total": 5040,
            "tax": 240,
            "beforeTax": 4800,
            "roomNumber": null
          }
        ],
        "currency": "INR",
        "subtotal": 4800,
        "discount": 0,
        "tax": 240,
        "total": 5040,
        "taxIncluded": 0,
        "subtotalInclTax": 4800,
        "discountInclTax": 0,
        "amountPaid": 0,
        "refunded": 0,
        "balance": 5040,
        "payNow": 0,
        "paymentMethod": "Pay at the hotel",
        "cancellation": {
          "canCancel": true,
          "days": 50,
          "percent": 0,
          "paid": 0,
          "fee": 0,
          "refund": 0,
          "due": 0,
          "refundTo": "wallet",
          "policy": {
            "refundable": true,
            "slabs": [
              {
                "fromDays": 1,
                "percent": 0
              }
            ],
            "freeCancellationUntil": "2027-02-03",
            "refundTo": "wallet",
            "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
          },
          "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
        },
        "createdAt": "2026-12-16T14:59:32.000Z",
        "payOnline": {
          "canPay": true,
          "balance": 5040,
          "url": "/api/hotels/bookings/hb_…/pay",
          "message": null
        },
        "invoice": {
          "available": true,
          "number": null,
          "issuedAt": null,
          "url": "/api/hotels/bookings/hb_…/invoice"
        },
        "wallet": {
          "key": "wlt_…",
          "balance": 4000
        }
      }
    }
  },
  "customer.me.hotels#homestay-villa": {
    "data": [
      {
        "id": 41,
        "number": "HV-1041",
        "status": "confirmed",
        "paymentStatus": "unpaid",
        "hotel": {
          "id": 7,
          "name": "Apple Orchard Homestay",
          "propertyType": "homestay-villa",
          "propertyTypeLabel": "Homestay & Villa"
        },
        "checkIn": "2027-02-04",
        "checkOut": "2027-02-06",
        "nights": 2,
        "currency": "INR",
        "total": 5040,
        "amountPaid": 0,
        "createdAt": "2026-12-16T14:59:32.000Z"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 10,
        "total": 2,
        "pageCount": 1
      },
      "linked": true
    }
  },
  "customer.me.hotel#homestay-villa": {
    "data": {
      "id": 40,
      "number": "HV-1040",
      "key": "hb_…",
      "status": "confirmed",
      "statusLabel": "Confirmed",
      "paymentStatus": "paid",
      "hotel": {
        "id": 7,
        "name": "Apple Orchard Homestay",
        "propertyType": "homestay-villa",
        "propertyTypeLabel": "Homestay & Villa"
      },
      "checkIn": "2027-01-30",
      "checkOut": "2027-02-01",
      "nights": 2,
      "adults": 2,
      "children": 0,
      "guest": {
        "name": "Ravi Kumar",
        "email": "ravi@example.com",
        "phone": "+91 98765 43210",
        "whatsappSame": true,
        "whatsapp": null
      },
      "guests": [
        {
          "name": "Ravi Kumar",
          "age": 34
        }
      ],
      "specialRequests": null,
      "arrivalTime": null,
      "rooms": [
        {
          "roomType": "Orchard Room",
          "ratePlan": "With breakfast",
          "mealPlan": "CP",
          "adults": 2,
          "children": 0,
          "total": 5460,
          "tax": 260,
          "beforeTax": 5200,
          "roomNumber": null
        }
      ],
      "currency": "INR",
      "subtotal": 5200,
      "discount": 0,
      "tax": 260,
      "total": 5460,
      "taxIncluded": 0,
      "subtotalInclTax": 5200,
      "discountInclTax": 0,
      "amountPaid": 5460,
      "refunded": 0,
      "balance": 0,
      "payNow": 5460,
      "paymentMethod": "Razorpay",
      "cancellation": {
        "canCancel": true,
        "days": 45,
        "percent": 0,
        "paid": 5460,
        "fee": 0,
        "refund": 5460,
        "due": 0,
        "refundTo": "wallet",
        "policy": {
          "refundable": true,
          "slabs": [
            {
              "fromDays": 1,
              "percent": 0
            }
          ],
          "freeCancellationUntil": "2027-01-29",
          "refundTo": "wallet",
          "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
        },
        "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
      },
      "createdAt": "2026-12-16T14:59:32.000Z",
      "payOnline": {
        "canPay": false,
        "balance": 0,
        "url": null,
        "message": "Nothing is due on this booking."
      },
      "invoice": {
        "available": true,
        "number": "INV/2026-27/0018",
        "issuedAt": "2026-12-16T14:59:32.000Z",
        "url": "/api/hotels/bookings/hb_…/invoice"
      },
      "wallet": {
        "key": "wlt_…",
        "balance": 4000
      }
    }
  },
  "customer.me.hotel.cancellation#homestay-villa": {
    "data": {
      "canCancel": true,
      "days": 50,
      "percent": 0,
      "paid": 0,
      "fee": 0,
      "refund": 0,
      "due": 0,
      "refundTo": "wallet",
      "policy": {
        "refundable": true,
        "slabs": [
          {
            "fromDays": 1,
            "percent": 0
          }
        ],
        "freeCancellationUntil": "2027-02-03",
        "refundTo": "wallet",
        "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
      },
      "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
    }
  },
  "customer.me.hotel.pay#homestay-villa": {
    "data": {
      "payment": {
        "provider": "razorpay",
        "keyId": "rzp_test_…",
        "razorpayOrderId": "order_…",
        "amount": 504000,
        "currency": "INR",
        "name": "Trip Quickly",
        "description": "Apple Orchard Homestay · HV-1041 · balance",
        "prefill": {
          "name": "Ravi Kumar",
          "email": "ravi@example.com",
          "contact": "+91 98765 43210"
        },
        "verifyUrl": "/api/hotels/bookings/hb_…/razorpay/verify"
      },
      "booking": {
        "id": 41,
        "number": "HV-1041",
        "key": "hb_…",
        "status": "confirmed",
        "statusLabel": "Confirmed",
        "paymentStatus": "unpaid",
        "hotel": {
          "id": 7,
          "name": "Apple Orchard Homestay",
          "propertyType": "homestay-villa",
          "propertyTypeLabel": "Homestay & Villa"
        },
        "checkIn": "2027-02-04",
        "checkOut": "2027-02-06",
        "nights": 2,
        "adults": 2,
        "children": 0,
        "guest": {
          "name": "Ravi Kumar",
          "email": "ravi@example.com",
          "phone": "+91 98765 43210",
          "whatsappSame": true,
          "whatsapp": null
        },
        "guests": [
          {
            "name": "Ravi Kumar",
            "age": 34
          }
        ],
        "specialRequests": null,
        "arrivalTime": null,
        "rooms": [
          {
            "roomType": "Orchard Room",
            "ratePlan": "Room only",
            "mealPlan": "EP",
            "adults": 2,
            "children": 0,
            "total": 5040,
            "tax": 240,
            "beforeTax": 4800,
            "roomNumber": null
          }
        ],
        "currency": "INR",
        "subtotal": 4800,
        "discount": 0,
        "tax": 240,
        "total": 5040,
        "taxIncluded": 0,
        "subtotalInclTax": 4800,
        "discountInclTax": 0,
        "amountPaid": 0,
        "refunded": 0,
        "balance": 5040,
        "payNow": 0,
        "paymentMethod": "Pay at the hotel",
        "cancellation": {
          "canCancel": true,
          "days": 50,
          "percent": 0,
          "paid": 0,
          "fee": 0,
          "refund": 0,
          "due": 0,
          "refundTo": "wallet",
          "policy": {
            "refundable": true,
            "slabs": [
              {
                "fromDays": 1,
                "percent": 0
              }
            ],
            "freeCancellationUntil": "2027-02-03",
            "refundTo": "wallet",
            "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
          },
          "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
        },
        "createdAt": "2026-12-16T14:59:32.000Z",
        "payOnline": {
          "canPay": true,
          "balance": 5040,
          "url": "/api/hotels/bookings/hb_…/pay",
          "message": null
        },
        "invoice": {
          "available": true,
          "number": null,
          "issuedAt": null,
          "url": "/api/hotels/bookings/hb_…/invoice"
        },
        "wallet": {
          "key": "wlt_…",
          "balance": 4000
        }
      }
    }
  },
  "customer.me.hotel.cancel#homestay-villa": {
    "data": {
      "booking": {
        "number": "HV-1041",
        "key": "hb_…",
        "status": "cancelled",
        "statusLabel": "Cancelled",
        "paymentStatus": "unpaid",
        "hotel": {
          "id": 7,
          "name": "Apple Orchard Homestay",
          "propertyType": "homestay-villa",
          "propertyTypeLabel": "Homestay & Villa"
        },
        "checkIn": "2027-02-04",
        "checkOut": "2027-02-06",
        "nights": 2,
        "adults": 2,
        "children": 0,
        "guest": {
          "name": "Ravi Kumar",
          "email": "ravi@example.com",
          "phone": "+91 98765 43210",
          "whatsappSame": true,
          "whatsapp": null
        },
        "guests": [
          {
            "name": "Ravi Kumar",
            "age": 34
          }
        ],
        "specialRequests": null,
        "arrivalTime": null,
        "rooms": [
          {
            "roomType": "Orchard Room",
            "ratePlan": "Room only",
            "mealPlan": "EP",
            "adults": 2,
            "children": 0,
            "total": 5040,
            "tax": 240,
            "beforeTax": 4800,
            "roomNumber": null
          }
        ],
        "currency": "INR",
        "subtotal": 4800,
        "discount": 0,
        "tax": 240,
        "total": 5040,
        "taxIncluded": 0,
        "subtotalInclTax": 4800,
        "discountInclTax": 0,
        "amountPaid": 0,
        "refunded": 0,
        "balance": 5040,
        "payNow": 0,
        "paymentMethod": "Pay at the hotel",
        "cancellation": {
          "canCancel": false,
          "days": 50,
          "percent": null,
          "paid": 0,
          "fee": null,
          "refund": null,
          "due": 0,
          "refundTo": "wallet",
          "policy": {
            "refundable": true,
            "slabs": [
              {
                "fromDays": 1,
                "percent": 0
              }
            ],
            "freeCancellationUntil": "2027-02-03",
            "refundTo": "wallet",
            "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
          },
          "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
        },
        "createdAt": "2026-12-16T14:59:32.000Z",
        "payOnline": {
          "canPay": false,
          "balance": 5040,
          "url": null,
          "message": "This booking cannot be paid now."
        },
        "invoice": {
          "available": false,
          "number": null,
          "issuedAt": null,
          "url": null
        },
        "wallet": {
          "key": "wlt_…",
          "balance": 4000
        }
      }
    }
  },
  "hotels.booking.cancel#homestay-villa": {
    "data": {
      "number": "HV-1042",
      "key": "hb_…",
      "status": "cancelled",
      "statusLabel": "Cancelled",
      "paymentStatus": "unpaid",
      "hotel": {
        "id": 7,
        "name": "Apple Orchard Homestay",
        "propertyType": "homestay-villa",
        "propertyTypeLabel": "Homestay & Villa"
      },
      "checkIn": "2027-02-09",
      "checkOut": "2027-02-11",
      "nights": 2,
      "adults": 2,
      "children": 0,
      "guest": {
        "name": "Ravi Kumar",
        "email": "ravi@example.com",
        "phone": "+91 98765 43210",
        "whatsappSame": true,
        "whatsapp": null
      },
      "guests": [
        {
          "name": "Ravi Kumar",
          "age": 34
        }
      ],
      "specialRequests": null,
      "arrivalTime": null,
      "rooms": [
        {
          "roomType": "Orchard Room",
          "ratePlan": "With breakfast",
          "mealPlan": "CP",
          "adults": 2,
          "children": 0,
          "total": 5460,
          "tax": 260,
          "beforeTax": 5200,
          "roomNumber": null
        }
      ],
      "currency": "INR",
      "subtotal": 5200,
      "discount": 0,
      "tax": 260,
      "total": 5460,
      "taxIncluded": 0,
      "subtotalInclTax": 5200,
      "discountInclTax": 0,
      "amountPaid": 0,
      "refunded": 0,
      "balance": 5460,
      "payNow": 5460,
      "paymentMethod": "Razorpay",
      "cancellation": {
        "canCancel": false,
        "days": 55,
        "percent": null,
        "paid": 0,
        "fee": null,
        "refund": null,
        "due": 0,
        "refundTo": "wallet",
        "policy": {
          "refundable": true,
          "slabs": [
            {
              "fromDays": 1,
              "percent": 0
            }
          ],
          "freeCancellationUntil": "2027-02-08",
          "refundTo": "wallet",
          "text": "1+ days before check-in: no charge · On the check-in day: 100% charge. The charge is a % of what you have paid; the rest goes to your TripQuickly Wallet for a…"
        },
        "policyText": "1+ days before check-in: no charge · On the check-in day: 100% charge"
      },
      "createdAt": "2026-12-16T14:59:33.000Z",
      "payOnline": {
        "canPay": false,
        "balance": 5460,
        "url": null,
        "message": "This booking cannot be paid now."
      },
      "invoice": {
        "available": false,
        "number": null,
        "issuedAt": null,
        "url": null
      },
      "wallet": {
        "key": "wlt_…",
        "balance": 4000
      }
    }
  },
  "customer.me.hotel.review#homestay-villa": {
    "data": {
      "id": 19,
      "status": "pending",
      "message": "Thank you! Your review will appear after a quick check."
    }
  },
  "hotels.waitlist#homestay-villa": {
    "data": {
      "id": 6,
      "status": "waiting",
      "message": "You are on the waitlist. We will contact you as soon as a room frees up."
    }
  },
  "hotels.booking.review#homestay-villa": {
    "data": {
      "id": 20,
      "status": "pending",
      "message": "Thank you! Your review will appear after a quick check."
    }
  },
  "content.find#group-packages": {
    "data": [
      {
        "id": 6,
        "title": "Rajasthan Royal Heritage Tour",
        "slug": "rajasthan-royal-heritage-tour",
        "duration_days": 8,
        "duration_nights": 7,
        "hotel_category_rating": null,
        "train_ticket_included": false,
        "flight_ticket_included": false,
        "excerpt": "Amber Fort, Lake Pichola sunsets and a night in a desert camp under the stars.",
        "description": "<p>Amber Fort, Lake Pichola sunsets and a night in a desert camp under the stars.</p>",
        "featured_image": {
          "id": 9,
          "name": "rajasthan.jpg",
          "alternativeText": "Rajasthan Forts (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 29885,
          "url": "/uploads/dummy/dummy-rajasthan-54a731.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:32.000Z",
          "updatedAt": "2026-12-12T13:17:32.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-rajasthan-54a731.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
              "width": 245,
              "height": 156,
              "size": 1572,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp",
              "width": 500,
              "height": 313,
              "size": 3288,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-rajasthan-54a731.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-rajasthan-54a731.webp",
              "width": 750,
              "height": 469,
              "size": 5064,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-rajasthan-54a731.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-rajasthan-54a731.webp",
              "width": 1000,
              "height": 625,
              "size": 7450,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp 500w,…",
          "focalPoint": null
        },
        "gallery": [
          {
            "id": 9,
            "name": "rajasthan.jpg",
            "alternativeText": "Rajasthan Forts (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 29885,
            "url": "/uploads/dummy/dummy-rajasthan-54a731.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:32.000Z",
            "updatedAt": "2026-12-12T13:17:32.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-rajasthan-54a731.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
                "width": 245,
                "height": 156,
                "size": 1572,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp",
                "width": 500,
                "height": 313,
                "size": 3288,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-rajasthan-54a731.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-rajasthan-54a731.webp",
                "width": 750,
                "height": 469,
                "size": 5064,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-rajasthan-54a731.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-rajasthan-54a731.webp",
                "width": 1000,
                "height": 625,
                "size": 7450,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp 500w,…",
            "focalPoint": null
          }
        ],
        "inclusions": null,
        "itinerary": [
          {
            "day": 1,
            "title": "Arrive Jaipur",
            "description": "<p>Hawa Mahal and the bazaars.</p>",
            "meals": "Breakfast",
            "photos": [
              {
                "id": 9,
                "name": "rajasthan.jpg",
                "alternativeText": "Rajasthan Forts (demo image)",
                "caption": null,
                "width": 1600,
                "height": 1000,
                "mime": "image/jpeg",
                "ext": ".jpg",
                "size": 29885,
                "url": "/uploads/dummy/dummy-rajasthan-54a731.jpg",
                "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
                "folderId": null,
                "kind": "image",
                "createdAt": "2026-12-12T13:17:32.000Z",
                "updatedAt": "2026-12-12T13:17:32.000Z",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-rajasthan-54a731.jpg",
                "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
                "formats": {
                  "thumbnail": {
                    "url": "/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
                    "width": 245,
                    "height": 156,
                    "size": 1572,
                    "mime": "image/webp",
                    "label": "Thumbnail"
                  },
                  "small": {
                    "url": "/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp",
                    "width": 500,
                    "height": 313,
                    "size": 3288,
                    "mime": "image/webp",
                    "label": "Small"
                  },
                  "medium": {
                    "url": "/uploads/dummy/formats/medium_dummy-rajasthan-54a731.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-rajasthan-54a731.webp",
                    "width": 750,
                    "height": 469,
                    "size": 5064,
                    "mime": "image/webp",
                    "label": "Medium"
                  },
                  "large": {
                    "url": "/uploads/dummy/formats/large_dummy-rajasthan-54a731.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-rajasthan-54a731.webp",
                    "width": 1000,
                    "height": 625,
                    "size": 7450,
                    "mime": "image/webp",
                    "label": "Large"
                  }
                },
                "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp 500w,…",
                "focalPoint": null
              }
            ]
          }
        ],
        "seo": {
          "meta_title": "Rajasthan Royal Heritage Tour | Trip Quickly",
          "meta_description": "Amber Fort, Lake Pichola sunsets and a night in a desert camp under the stars.",
          "keywords": null,
          "canonical_url": null,
          "og_image": {
            "id": 9,
            "name": "rajasthan.jpg",
            "alternativeText": "Rajasthan Forts (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 29885,
            "url": "/uploads/dummy/dummy-rajasthan-54a731.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:32.000Z",
            "updatedAt": "2026-12-12T13:17:32.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-rajasthan-54a731.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
                "width": 245,
                "height": 156,
                "size": 1572,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp",
                "width": 500,
                "height": 313,
                "size": 3288,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-rajasthan-54a731.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-rajasthan-54a731.webp",
                "width": 750,
                "height": 469,
                "size": 5064,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-rajasthan-54a731.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-rajasthan-54a731.webp",
                "width": 1000,
                "height": 625,
                "size": 7450,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp 500w,…",
            "focalPoint": null
          },
          "no_index": false
        },
        "package_data": {
          "enabled": true,
          "trip_scope": "National",
          "regular_price": 29500,
          "min_persons": 1,
          "max_persons": 12,
          "overbook_seats": null,
          "variants": [],
          "travel_dates": [
            {
              "date": "2027-01-02",
              "seats": 22,
              "min_persons": null,
              "max_persons": null,
              "sales": []
            }
          ]
        },
        "author": {
          "id": 1
        },
        "status": "published",
        "publishedAt": "2026-12-12T13:17:42.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:42.000Z",
        "updatedAt": "2026-12-14T18:23:44.000Z",
        "pricing": {
          "per": "person",
          "bookable": true,
          "price": 26550,
          "priceHtml": "₹26,550.00",
          "regularPrice": 29500,
          "salePrice": 26550,
          "onSale": true,
          "activeSale": {
            "price": 26550,
            "startDate": "2026-12-12",
            "endDate": "2026-12-18",
            "travelDate": "2027-02-27",
            "bookableOnline": true
          },
          "sales": [
            {
              "price": 26550,
              "startDate": "2026-12-12",
              "endDate": "2026-12-18",
              "status": "running",
              "offer": "Weekend flash sale (demo)",
              "travelDates": [
                "2027-02-27"
              ]
            }
          ],
          "percentageOfSales": 10,
          "salesPriceSplit": {
            "price": 25285.71,
            "tax": 1264.29,
            "total": 26550,
            "taxRate": 5
          },
          "priceSplit": {
            "price": 25285.71,
            "tax": 1264.29,
            "total": 26550,
            "taxRate": 5
          },
          "regularPriceSplit": {
            "price": 28095.24,
            "tax": 1404.76,
            "total": 29500,
            "taxRate": 5
          },
          "pricesIncludeTax": true,
          "taxRate": 5,
          "currency": "INR",
          "festival": null,
          "offer": {
            "id": 2,
            "name": "Weekend flash sale (demo)",
            "badge": "Flash sale",
            "key": "2:0",
            "endsAt": "2026-12-16T23:59",
            "minPersons": 2,
            "maxPersons": null
          },
          "bookingStyle": "fixed-dates",
          "travelDate": {
            "required": true,
            "choose": "fixed-date",
            "dates": [
              "2027-02-27"
            ],
            "closesDaysBefore": 60
          },
          "persons": {
            "min": 1,
            "max": 12,
            "seatsPerTravelDate": null
          },
          "purchasable": true,
          "rating": null,
          "packageType": "Group Package",
          "variants": [],
          "fromDate": "2027-02-27",
          "beforeOffer": 29500
        }
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 2,
        "pageCount": 3,
        "total": 6
      }
    }
  },
  "content.findOne#group-packages": {
    "data": {
      "id": 6,
      "title": "Rajasthan Royal Heritage Tour",
      "slug": "rajasthan-royal-heritage-tour",
      "duration_days": 8,
      "duration_nights": 7,
      "hotel_category_rating": null,
      "train_ticket_included": false,
      "flight_ticket_included": false,
      "excerpt": "Amber Fort, Lake Pichola sunsets and a night in a desert camp under the stars.",
      "description": "<p>Amber Fort, Lake Pichola sunsets and a night in a desert camp under the stars.</p>",
      "featured_image": {
        "id": 9,
        "name": "rajasthan.jpg",
        "alternativeText": "Rajasthan Forts (demo image)",
        "caption": null,
        "width": 1600,
        "height": 1000,
        "mime": "image/jpeg",
        "ext": ".jpg",
        "size": 29885,
        "url": "/uploads/dummy/dummy-rajasthan-54a731.jpg",
        "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
        "folderId": null,
        "kind": "image",
        "createdAt": "2026-12-12T13:17:32.000Z",
        "updatedAt": "2026-12-12T13:17:32.000Z",
        "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-rajasthan-54a731.jpg",
        "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
        "formats": {
          "thumbnail": {
            "url": "/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
            "width": 245,
            "height": 156,
            "size": 1572,
            "mime": "image/webp",
            "label": "Thumbnail"
          },
          "small": {
            "url": "/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp",
            "width": 500,
            "height": 313,
            "size": 3288,
            "mime": "image/webp",
            "label": "Small"
          },
          "medium": {
            "url": "/uploads/dummy/formats/medium_dummy-rajasthan-54a731.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-rajasthan-54a731.webp",
            "width": 750,
            "height": 469,
            "size": 5064,
            "mime": "image/webp",
            "label": "Medium"
          },
          "large": {
            "url": "/uploads/dummy/formats/large_dummy-rajasthan-54a731.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-rajasthan-54a731.webp",
            "width": 1000,
            "height": 625,
            "size": 7450,
            "mime": "image/webp",
            "label": "Large"
          }
        },
        "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp 500w,…",
        "focalPoint": null
      },
      "gallery": [
        {
          "id": 9,
          "name": "rajasthan.jpg",
          "alternativeText": "Rajasthan Forts (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 29885,
          "url": "/uploads/dummy/dummy-rajasthan-54a731.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:32.000Z",
          "updatedAt": "2026-12-12T13:17:32.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-rajasthan-54a731.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
              "width": 245,
              "height": 156,
              "size": 1572,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp",
              "width": 500,
              "height": 313,
              "size": 3288,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-rajasthan-54a731.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-rajasthan-54a731.webp",
              "width": 750,
              "height": 469,
              "size": 5064,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-rajasthan-54a731.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-rajasthan-54a731.webp",
              "width": 1000,
              "height": 625,
              "size": 7450,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp 500w,…",
          "focalPoint": null
        }
      ],
      "inclusions": null,
      "itinerary": [
        {
          "day": 1,
          "title": "Arrive Jaipur",
          "description": "<p>Hawa Mahal and the bazaars.</p>",
          "meals": "Breakfast",
          "photos": [
            {
              "id": 9,
              "name": "rajasthan.jpg",
              "alternativeText": "Rajasthan Forts (demo image)",
              "caption": null,
              "width": 1600,
              "height": 1000,
              "mime": "image/jpeg",
              "ext": ".jpg",
              "size": 29885,
              "url": "/uploads/dummy/dummy-rajasthan-54a731.jpg",
              "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
              "folderId": null,
              "kind": "image",
              "createdAt": "2026-12-12T13:17:32.000Z",
              "updatedAt": "2026-12-12T13:17:32.000Z",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-rajasthan-54a731.jpg",
              "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
              "formats": {
                "thumbnail": {
                  "url": "/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
                  "width": 245,
                  "height": 156,
                  "size": 1572,
                  "mime": "image/webp",
                  "label": "Thumbnail"
                },
                "small": {
                  "url": "/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp",
                  "width": 500,
                  "height": 313,
                  "size": 3288,
                  "mime": "image/webp",
                  "label": "Small"
                },
                "medium": {
                  "url": "/uploads/dummy/formats/medium_dummy-rajasthan-54a731.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-rajasthan-54a731.webp",
                  "width": 750,
                  "height": 469,
                  "size": 5064,
                  "mime": "image/webp",
                  "label": "Medium"
                },
                "large": {
                  "url": "/uploads/dummy/formats/large_dummy-rajasthan-54a731.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-rajasthan-54a731.webp",
                  "width": 1000,
                  "height": 625,
                  "size": 7450,
                  "mime": "image/webp",
                  "label": "Large"
                }
              },
              "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp 500w,…",
              "focalPoint": null
            }
          ]
        }
      ],
      "seo": {
        "meta_title": "Rajasthan Royal Heritage Tour | Trip Quickly",
        "meta_description": "Amber Fort, Lake Pichola sunsets and a night in a desert camp under the stars.",
        "keywords": null,
        "canonical_url": null,
        "og_image": {
          "id": 9,
          "name": "rajasthan.jpg",
          "alternativeText": "Rajasthan Forts (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 29885,
          "url": "/uploads/dummy/dummy-rajasthan-54a731.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:32.000Z",
          "updatedAt": "2026-12-12T13:17:32.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-rajasthan-54a731.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-rajasthan-54a731.webp",
              "width": 245,
              "height": 156,
              "size": 1572,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp",
              "width": 500,
              "height": 313,
              "size": 3288,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-rajasthan-54a731.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-rajasthan-54a731.webp",
              "width": 750,
              "height": 469,
              "size": 5064,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-rajasthan-54a731.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-rajasthan-54a731.webp",
              "width": 1000,
              "height": 625,
              "size": 7450,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-rajasthan-54a731.webp 500w,…",
          "focalPoint": null
        },
        "no_index": false
      },
      "package_data": {
        "enabled": true,
        "trip_scope": "National",
        "regular_price": 29500,
        "min_persons": 1,
        "max_persons": 12,
        "overbook_seats": null,
        "variants": [],
        "travel_dates": [
          {
            "date": "2027-01-02",
            "seats": 22,
            "min_persons": null,
            "max_persons": null,
            "sales": []
          }
        ]
      },
      "author": {
        "id": 1
      },
      "status": "published",
      "publishedAt": "2026-12-12T13:17:42.000Z",
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-12T13:17:42.000Z",
      "updatedAt": "2026-12-14T18:23:44.000Z",
      "pricing": {
        "per": "person",
        "bookable": true,
        "price": 26550,
        "priceHtml": "₹26,550.00",
        "regularPrice": 29500,
        "salePrice": 26550,
        "onSale": true,
        "activeSale": {
          "price": 26550,
          "startDate": "2026-12-12",
          "endDate": "2026-12-18",
          "travelDate": "2027-02-27",
          "bookableOnline": true
        },
        "sales": [
          {
            "price": 26550,
            "startDate": "2026-12-12",
            "endDate": "2026-12-18",
            "status": "running",
            "offer": "Weekend flash sale (demo)",
            "travelDates": [
              "2027-02-27"
            ]
          }
        ],
        "percentageOfSales": 10,
        "salesPriceSplit": {
          "price": 25285.71,
          "tax": 1264.29,
          "total": 26550,
          "taxRate": 5
        },
        "priceSplit": {
          "price": 25285.71,
          "tax": 1264.29,
          "total": 26550,
          "taxRate": 5
        },
        "regularPriceSplit": {
          "price": 28095.24,
          "tax": 1404.76,
          "total": 29500,
          "taxRate": 5
        },
        "pricesIncludeTax": true,
        "taxRate": 5,
        "currency": "INR",
        "festival": null,
        "offer": {
          "id": 2,
          "name": "Weekend flash sale (demo)",
          "badge": "Flash sale",
          "key": "2:0",
          "endsAt": "2026-12-16T23:59",
          "minPersons": 2,
          "maxPersons": null
        },
        "bookingStyle": "fixed-dates",
        "travelDate": {
          "required": true,
          "choose": "fixed-date",
          "dates": [
            "2027-02-27"
          ],
          "closesDaysBefore": 60
        },
        "persons": {
          "min": 1,
          "max": 12,
          "seatsPerTravelDate": null
        },
        "purchasable": true,
        "rating": null,
        "packageType": "Group Package",
        "variants": [],
        "fromDate": "2027-02-27",
        "beforeOffer": 29500
      }
    },
    "meta": {}
  },
  "content.find#personal-packages": {
    "data": [
      {
        "id": 6,
        "title": "Andaman Island Hopper",
        "slug": "andaman-island-hopper",
        "duration_days": 6,
        "duration_nights": 5,
        "trip_type": null,
        "hotel_category": null,
        "hotel_category_rating": null,
        "train_ticket_included": false,
        "flight_ticket_included": false,
        "excerpt": "Radhanagar beach, a try-dive at Elephant beach and the Cellular Jail light show.",
        "description": "<p>Radhanagar beach, a try-dive at Elephant beach and the Cellular Jail light show.</p>",
        "featured_image": {
          "id": 11,
          "name": "andaman.jpg",
          "alternativeText": "Andaman Islands (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 38792,
          "url": "/uploads/dummy/dummy-andaman-953c84.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:32.000Z",
          "updatedAt": "2026-12-12T13:17:32.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-andaman-953c84.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
              "width": 245,
              "height": 156,
              "size": 2100,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
              "width": 500,
              "height": 313,
              "size": 4754,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
              "width": 750,
              "height": 469,
              "size": 7412,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
              "width": 1000,
              "height": 625,
              "size": 10304,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp 500w,…",
          "focalPoint": null
        },
        "gallery": [
          {
            "id": 11,
            "name": "andaman.jpg",
            "alternativeText": "Andaman Islands (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 38792,
            "url": "/uploads/dummy/dummy-andaman-953c84.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:32.000Z",
            "updatedAt": "2026-12-12T13:17:32.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-andaman-953c84.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                "width": 245,
                "height": 156,
                "size": 2100,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
                "width": 500,
                "height": 313,
                "size": 4754,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
                "width": 750,
                "height": 469,
                "size": 7412,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
                "width": 1000,
                "height": 625,
                "size": 10304,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp 500w,…",
            "focalPoint": null
          }
        ],
        "inclusions": null,
        "itinerary": [
          {
            "day": 1,
            "title": "Arrive Port Blair",
            "description": "<p>Cellular Jail light show.</p>",
            "meals": "None",
            "photos": [
              {
                "id": 11,
                "name": "andaman.jpg",
                "alternativeText": "Andaman Islands (demo image)",
                "caption": null,
                "width": 1600,
                "height": 1000,
                "mime": "image/jpeg",
                "ext": ".jpg",
                "size": 38792,
                "url": "/uploads/dummy/dummy-andaman-953c84.jpg",
                "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                "folderId": null,
                "kind": "image",
                "createdAt": "2026-12-12T13:17:32.000Z",
                "updatedAt": "2026-12-12T13:17:32.000Z",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-andaman-953c84.jpg",
                "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                "formats": {
                  "thumbnail": {
                    "url": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                    "width": 245,
                    "height": 156,
                    "size": 2100,
                    "mime": "image/webp",
                    "label": "Thumbnail"
                  },
                  "small": {
                    "url": "/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
                    "width": 500,
                    "height": 313,
                    "size": 4754,
                    "mime": "image/webp",
                    "label": "Small"
                  },
                  "medium": {
                    "url": "/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
                    "width": 750,
                    "height": 469,
                    "size": 7412,
                    "mime": "image/webp",
                    "label": "Medium"
                  },
                  "large": {
                    "url": "/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
                    "width": 1000,
                    "height": 625,
                    "size": 10304,
                    "mime": "image/webp",
                    "label": "Large"
                  }
                },
                "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp 500w,…",
                "focalPoint": null
              }
            ]
          }
        ],
        "seo": {
          "meta_title": "Andaman Island Hopper | Trip Quickly",
          "meta_description": "Radhanagar beach, a try-dive at Elephant beach and the Cellular Jail light show.",
          "keywords": null,
          "canonical_url": null,
          "og_image": {
            "id": 11,
            "name": "andaman.jpg",
            "alternativeText": "Andaman Islands (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 38792,
            "url": "/uploads/dummy/dummy-andaman-953c84.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:32.000Z",
            "updatedAt": "2026-12-12T13:17:32.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-andaman-953c84.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                "width": 245,
                "height": 156,
                "size": 2100,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
                "width": 500,
                "height": 313,
                "size": 4754,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
                "width": 750,
                "height": 469,
                "size": 7412,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
                "width": 1000,
                "height": 625,
                "size": 10304,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp 500w,…",
            "focalPoint": null
          },
          "no_index": false
        },
        "package_data": {
          "enabled": true,
          "trip_scope": "National",
          "regular_price": 34500,
          "min_persons": 2,
          "max_persons": 6,
          "overbook_seats": null,
          "variants": [],
          "seats_per_date": 16,
          "sales": [
            {
              "price": 31900,
              "start_date": "2026-12-10",
              "end_date": "2027-01-02"
            }
          ]
        },
        "author": {
          "id": 1
        },
        "status": "published",
        "publishedAt": "2026-12-12T13:17:42.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:42.000Z",
        "updatedAt": "2026-12-14T18:23:44.000Z",
        "pricing": {
          "per": "person",
          "bookable": true,
          "price": 28710,
          "priceHtml": "₹28,710.00",
          "regularPrice": 34500,
          "salePrice": 28710,
          "onSale": true,
          "activeSale": {
            "price": 31900,
            "startDate": "2026-12-10",
            "endDate": "2027-01-02"
          },
          "sales": [
            {
              "price": 28710,
              "startDate": "2026-12-12",
              "endDate": "2026-12-18",
              "status": "running",
              "offer": "Weekend flash sale (demo)"
            }
          ],
          "percentageOfSales": 16.78,
          "salesPriceSplit": {
            "price": 27342.86,
            "tax": 1367.14,
            "total": 28710,
            "taxRate": 5
          },
          "priceSplit": {
            "price": 27342.86,
            "tax": 1367.14,
            "total": 28710,
            "taxRate": 5
          },
          "regularPriceSplit": {
            "price": 32857.14,
            "tax": 1642.86,
            "total": 34500,
            "taxRate": 5
          },
          "pricesIncludeTax": true,
          "taxRate": 5,
          "currency": "INR",
          "festival": null,
          "offer": {
            "id": 2,
            "name": "Weekend flash sale (demo)",
            "badge": "Flash sale",
            "key": "2:0",
            "endsAt": "2026-12-16T23:59",
            "minPersons": 2,
            "maxPersons": null
          },
          "bookingStyle": "any-date",
          "travelDate": {
            "required": true,
            "choose": "any",
            "earliest": "2026-12-23",
            "closesDaysBefore": 7
          },
          "persons": {
            "min": 2,
            "max": 6,
            "seatsPerTravelDate": 2
          },
          "purchasable": true,
          "rating": null,
          "packageType": "Personal Package",
          "variants": []
        }
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 2,
        "pageCount": 3,
        "total": 6
      }
    }
  },
  "content.findOne#personal-packages": {
    "data": {
      "id": 6,
      "title": "Andaman Island Hopper",
      "slug": "andaman-island-hopper",
      "duration_days": 6,
      "duration_nights": 5,
      "trip_type": null,
      "hotel_category": null,
      "hotel_category_rating": null,
      "train_ticket_included": false,
      "flight_ticket_included": false,
      "excerpt": "Radhanagar beach, a try-dive at Elephant beach and the Cellular Jail light show.",
      "description": "<p>Radhanagar beach, a try-dive at Elephant beach and the Cellular Jail light show.</p>",
      "featured_image": {
        "id": 11,
        "name": "andaman.jpg",
        "alternativeText": "Andaman Islands (demo image)",
        "caption": null,
        "width": 1600,
        "height": 1000,
        "mime": "image/jpeg",
        "ext": ".jpg",
        "size": 38792,
        "url": "/uploads/dummy/dummy-andaman-953c84.jpg",
        "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
        "folderId": null,
        "kind": "image",
        "createdAt": "2026-12-12T13:17:32.000Z",
        "updatedAt": "2026-12-12T13:17:32.000Z",
        "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-andaman-953c84.jpg",
        "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
        "formats": {
          "thumbnail": {
            "url": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
            "width": 245,
            "height": 156,
            "size": 2100,
            "mime": "image/webp",
            "label": "Thumbnail"
          },
          "small": {
            "url": "/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
            "width": 500,
            "height": 313,
            "size": 4754,
            "mime": "image/webp",
            "label": "Small"
          },
          "medium": {
            "url": "/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
            "width": 750,
            "height": 469,
            "size": 7412,
            "mime": "image/webp",
            "label": "Medium"
          },
          "large": {
            "url": "/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
            "width": 1000,
            "height": 625,
            "size": 10304,
            "mime": "image/webp",
            "label": "Large"
          }
        },
        "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp 500w,…",
        "focalPoint": null
      },
      "gallery": [
        {
          "id": 11,
          "name": "andaman.jpg",
          "alternativeText": "Andaman Islands (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 38792,
          "url": "/uploads/dummy/dummy-andaman-953c84.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:32.000Z",
          "updatedAt": "2026-12-12T13:17:32.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-andaman-953c84.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
              "width": 245,
              "height": 156,
              "size": 2100,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
              "width": 500,
              "height": 313,
              "size": 4754,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
              "width": 750,
              "height": 469,
              "size": 7412,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
              "width": 1000,
              "height": 625,
              "size": 10304,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp 500w,…",
          "focalPoint": null
        }
      ],
      "inclusions": null,
      "itinerary": [
        {
          "day": 1,
          "title": "Arrive Port Blair",
          "description": "<p>Cellular Jail light show.</p>",
          "meals": "None",
          "photos": [
            {
              "id": 11,
              "name": "andaman.jpg",
              "alternativeText": "Andaman Islands (demo image)",
              "caption": null,
              "width": 1600,
              "height": 1000,
              "mime": "image/jpeg",
              "ext": ".jpg",
              "size": 38792,
              "url": "/uploads/dummy/dummy-andaman-953c84.jpg",
              "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
              "folderId": null,
              "kind": "image",
              "createdAt": "2026-12-12T13:17:32.000Z",
              "updatedAt": "2026-12-12T13:17:32.000Z",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-andaman-953c84.jpg",
              "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
              "formats": {
                "thumbnail": {
                  "url": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
                  "width": 245,
                  "height": 156,
                  "size": 2100,
                  "mime": "image/webp",
                  "label": "Thumbnail"
                },
                "small": {
                  "url": "/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
                  "width": 500,
                  "height": 313,
                  "size": 4754,
                  "mime": "image/webp",
                  "label": "Small"
                },
                "medium": {
                  "url": "/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
                  "width": 750,
                  "height": 469,
                  "size": 7412,
                  "mime": "image/webp",
                  "label": "Medium"
                },
                "large": {
                  "url": "/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
                  "width": 1000,
                  "height": 625,
                  "size": 10304,
                  "mime": "image/webp",
                  "label": "Large"
                }
              },
              "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp 500w,…",
              "focalPoint": null
            }
          ]
        }
      ],
      "seo": {
        "meta_title": "Andaman Island Hopper | Trip Quickly",
        "meta_description": "Radhanagar beach, a try-dive at Elephant beach and the Cellular Jail light show.",
        "keywords": null,
        "canonical_url": null,
        "og_image": {
          "id": 11,
          "name": "andaman.jpg",
          "alternativeText": "Andaman Islands (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 38792,
          "url": "/uploads/dummy/dummy-andaman-953c84.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:32.000Z",
          "updatedAt": "2026-12-12T13:17:32.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-andaman-953c84.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-andaman-953c84.webp",
              "width": 245,
              "height": 156,
              "size": 2100,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp",
              "width": 500,
              "height": 313,
              "size": 4754,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-andaman-953c84.webp",
              "width": 750,
              "height": 469,
              "size": 7412,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-andaman-953c84.webp",
              "width": 1000,
              "height": 625,
              "size": 10304,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-andaman-953c84.webp 500w,…",
          "focalPoint": null
        },
        "no_index": false
      },
      "package_data": {
        "enabled": true,
        "trip_scope": "National",
        "regular_price": 34500,
        "min_persons": 2,
        "max_persons": 6,
        "overbook_seats": null,
        "variants": [],
        "seats_per_date": 16,
        "sales": [
          {
            "price": 31900,
            "start_date": "2026-12-10",
            "end_date": "2027-01-02"
          }
        ]
      },
      "author": {
        "id": 1
      },
      "status": "published",
      "publishedAt": "2026-12-12T13:17:42.000Z",
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-12T13:17:42.000Z",
      "updatedAt": "2026-12-14T18:23:44.000Z",
      "pricing": {
        "per": "person",
        "bookable": true,
        "price": 28710,
        "priceHtml": "₹28,710.00",
        "regularPrice": 34500,
        "salePrice": 28710,
        "onSale": true,
        "activeSale": {
          "price": 31900,
          "startDate": "2026-12-10",
          "endDate": "2027-01-02"
        },
        "sales": [
          {
            "price": 28710,
            "startDate": "2026-12-12",
            "endDate": "2026-12-18",
            "status": "running",
            "offer": "Weekend flash sale (demo)"
          }
        ],
        "percentageOfSales": 16.78,
        "salesPriceSplit": {
          "price": 27342.86,
          "tax": 1367.14,
          "total": 28710,
          "taxRate": 5
        },
        "priceSplit": {
          "price": 27342.86,
          "tax": 1367.14,
          "total": 28710,
          "taxRate": 5
        },
        "regularPriceSplit": {
          "price": 32857.14,
          "tax": 1642.86,
          "total": 34500,
          "taxRate": 5
        },
        "pricesIncludeTax": true,
        "taxRate": 5,
        "currency": "INR",
        "festival": null,
        "offer": {
          "id": 2,
          "name": "Weekend flash sale (demo)",
          "badge": "Flash sale",
          "key": "2:0",
          "endsAt": "2026-12-16T23:59",
          "minPersons": 2,
          "maxPersons": null
        },
        "bookingStyle": "any-date",
        "travelDate": {
          "required": true,
          "choose": "any",
          "earliest": "2026-12-23",
          "closesDaysBefore": 7
        },
        "persons": {
          "min": 2,
          "max": 6,
          "seatsPerTravelDate": 2
        },
        "purchasable": true,
        "rating": null,
        "packageType": "Personal Package",
        "variants": []
      }
    },
    "meta": {}
  },
  "content.find#hotel-properties": {
    "data": [
      {
        "id": 6,
        "name": "Havelock Bay Resort",
        "slug": "havelock-bay-resort",
        "star_rating": 4,
        "hotel_location": {
          "id": 24
        },
        "short_description": "Beach cottages under coconut palms, a short walk from Radhanagar beach.",
        "description": "<p>Beach cottages under coconut palms, a short walk from Radhanagar beach.</p><p>Steps from the beach · Dive centre on site · Fresh seafood grill.</p><p><em>Demo hotel.</em></p>",
        "cover_image": {
          "id": 25,
          "name": "hotel6.jpg",
          "alternativeText": "Havelock Bay Resort (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 40894,
          "url": "/uploads/dummy/dummy-hotel6-b3c07e.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:36.000Z",
          "updatedAt": "2026-12-12T13:17:36.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-hotel6-b3c07e.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
              "width": 245,
              "height": 156,
              "size": 2802,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
              "width": 500,
              "height": 313,
              "size": 4984,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
              "width": 750,
              "height": 469,
              "size": 7306,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
              "width": 1000,
              "height": 625,
              "size": 9364,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp 500w,…",
          "focalPoint": null
        },
        "gallery": [
          {
            "id": 25,
            "name": "hotel6.jpg",
            "alternativeText": "Havelock Bay Resort (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 40894,
            "url": "/uploads/dummy/dummy-hotel6-b3c07e.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:36.000Z",
            "updatedAt": "2026-12-12T13:17:36.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-hotel6-b3c07e.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
                "width": 245,
                "height": 156,
                "size": 2802,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
                "width": 500,
                "height": 313,
                "size": 4984,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
                "width": 750,
                "height": 469,
                "size": 7306,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
                "width": 1000,
                "height": 625,
                "size": 9364,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp 500w,…",
            "focalPoint": null
          }
        ],
        "rooms": [
          {
            "name": "Sea View Cottage",
            "category": "Cottage",
            "bed_type": "King bed",
            "beds": 1,
            "view": "Sea view",
            "size_sqft": null,
            "description": "Sea View Cottage with sea view.",
            "smoking": false,
            "active": true,
            "inventory": {
              "total_rooms": 10,
              "room_numbers": null,
              "base_occupancy": 2,
              "max_adults": 3,
              "max_children": 2,
              "max_occupancy": 4,
              "extra_adult_price": 1200,
              "extra_child_price": 600,
              "overbook_limit": null
            },
            "media": {
              "photos": [
                {
                  "id": 29,
                  "name": "room.jpg",
                  "alternativeText": "Deluxe Room (demo image)",
                  "caption": null,
                  "width": 1600,
                  "height": 1000,
                  "mime": "image/jpeg",
                  "ext": ".jpg",
                  "size": 27554,
                  "url": "/uploads/dummy/dummy-room-01e570.jpg",
                  "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                  "folderId": null,
                  "kind": "image",
                  "createdAt": "2026-12-12T13:17:36.000Z",
                  "updatedAt": "2026-12-12T13:17:36.000Z",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-room-01e570.jpg",
                  "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                  "formats": {
                    "thumbnail": {
                      "url": "/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                      "width": 245,
                      "height": 156,
                      "size": 1110,
                      "mime": "image/webp",
                      "label": "Thumbnail"
                    },
                    "small": {
                      "url": "/uploads/dummy/formats/small_dummy-room-01e570.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-room-01e570.webp",
                      "width": 500,
                      "height": 313,
                      "size": 2190,
                      "mime": "image/webp",
                      "label": "Small"
                    },
                    "medium": {
                      "url": "/uploads/dummy/formats/medium_dummy-room-01e570.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-room-01e570.webp",
                      "width": 750,
                      "height": 469,
                      "size": 3544,
                      "mime": "image/webp",
                      "label": "Medium"
                    },
                    "large": {
                      "url": "/uploads/dummy/formats/large_dummy-room-01e570.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-room-01e570.webp",
                      "width": 1000,
                      "height": 625,
                      "size": 4852,
                      "mime": "image/webp",
                      "label": "Large"
                    }
                  },
                  "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-room-01e570.webp 500w, https://cms.example.com/uploads/dummy/formats/medium_dummy-room-01e570.webp…",
                  "focalPoint": null
                }
              ],
              "amenities": [
                "Air conditioning",
                "TV",
                "Wi-Fi",
                "Tea / coffee maker",
                "Hot water"
              ]
            },
            "rate_plans": [
              {
                "name": "Room only",
                "meal_plan": "Room only (EP)",
                "ac_type": "AC",
                "base_rate": 7400,
                "weekend_rate": 8600,
                "weekend_days": [
                  "Fri",
                  "Sat"
                ],
                "date_prices": [],
                "payment": "Pay at the hotel (no prepayment)",
                "deposit_percent": null,
                "refundable": true,
                "free_cancel_days": 2,
                "cancel_fee_percent": 100,
                "min_stay": 1,
                "max_stay": null,
                "min_advance_days": 0,
                "max_advance_days": null,
                "active": true,
                "rate_plan_id": 19
              }
            ],
            "room_id": 10
          }
        ],
        "location": {
          "address": "Demo Road, Havelock Island",
          "landmark": "Near Radhanagar Beach",
          "city": "Havelock Island",
          "state": "Andaman & Nicobar",
          "postcode": "744211",
          "country": "IN",
          "latitude": 11.9761,
          "longitude": 92.9876,
          "map_url": null
        },
        "contact": {
          "phone": "+91 90000 01006",
          "whatsapp": "+91 90000 01006",
          "email": "stay.havelockisland@example.com",
          "website": "https://tripquickly.example",
          "gstin": null
        },
        "policies": {
          "check_in_time": "13:00:00",
          "check_out_time": "11:00:00",
          "child_max_age": 12,
          "cancellation_policy": "Free cancellation up to 2 days before check-in.",
          "children_policy": "Children under 6 stay free with existing beds.",
          "id_proof": "Government photo ID for every adult.",
          "pets_policy": "Pets are not allowed.",
          "other_rules": null,
          "couple_friendly": true,
          "local_id_allowed": false,
          "smoking_allowed": false
        },
        "amenities": {
          "hotel_amenities": [
            "Free Wi-Fi",
            "Restaurant",
            "Bar",
            "Power backup"
          ],
          "other_amenities": "Bonfire on request · Travel desk"
        },
        "highlights": [
          {
            "text": "Steps from the beach"
          }
        ],
        "nearby": [
          {
            "name": "Radhanagar Beach",
            "type": "Attraction",
            "distance_km": 0.6
          }
        ],
        "seo": {
          "meta_title": "Havelock Bay Resort | Trip Quickly",
          "meta_description": "Beach cottages under coconut palms, a short walk from Radhanagar beach.",
          "keywords": null,
          "canonical_url": null,
          "og_image": {
            "id": 25,
            "name": "hotel6.jpg",
            "alternativeText": "Havelock Bay Resort (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 40894,
            "url": "/uploads/dummy/dummy-hotel6-b3c07e.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:36.000Z",
            "updatedAt": "2026-12-12T13:17:36.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-hotel6-b3c07e.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
                "width": 245,
                "height": 156,
                "size": 2802,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
                "width": 500,
                "height": 313,
                "size": 4984,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
                "width": 750,
                "height": 469,
                "size": 7306,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
                "width": 1000,
                "height": 625,
                "size": 9364,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp 500w,…",
            "focalPoint": null
          },
          "no_index": false
        },
        "stay_packages": [
          {
            "name": "Honeymoon package",
            "description": "Cake, flower bed decoration and a candle-light dinner",
            "price": 3500,
            "charge": "Per stay",
            "max_quantity": 1,
            "gst_percent": 18,
            "image": {
              "id": 25,
              "name": "hotel6.jpg",
              "alternativeText": "Havelock Bay Resort (demo image)",
              "caption": null,
              "width": 1600,
              "height": 1000,
              "mime": "image/jpeg",
              "ext": ".jpg",
              "size": 40894,
              "url": "/uploads/dummy/dummy-hotel6-b3c07e.jpg",
              "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
              "folderId": null,
              "kind": "image",
              "createdAt": "2026-12-12T13:17:36.000Z",
              "updatedAt": "2026-12-12T13:17:36.000Z",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-hotel6-b3c07e.jpg",
              "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
              "formats": {
                "thumbnail": {
                  "url": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
                  "width": 245,
                  "height": 156,
                  "size": 2802,
                  "mime": "image/webp",
                  "label": "Thumbnail"
                },
                "small": {
                  "url": "/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
                  "width": 500,
                  "height": 313,
                  "size": 4984,
                  "mime": "image/webp",
                  "label": "Small"
                },
                "medium": {
                  "url": "/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
                  "width": 750,
                  "height": 469,
                  "size": 7306,
                  "mime": "image/webp",
                  "label": "Medium"
                },
                "large": {
                  "url": "/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
                  "width": 1000,
                  "height": 625,
                  "size": 9364,
                  "mime": "image/webp",
                  "label": "Large"
                }
              },
              "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp 500w,…",
              "focalPoint": null
            },
            "active": true
          }
        ],
        "author": {
          "id": 1
        },
        "status": "published",
        "publishedAt": "2026-12-12T13:17:42.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:42.000Z",
        "updatedAt": "2026-12-12T13:17:42.000Z",
        "pricing": {
          "per": "night",
          "bookable": true,
          "price": 7400,
          "priceSplit": {
            "price": 7400,
            "tax": 370,
            "total": 7770,
            "taxRate": 5
          },
          "onSale": false,
          "activeSale": null,
          "sales": [],
          "percentageOfSales": null,
          "salesPriceSplit": null,
          "currency": "INR",
          "pricesIncludeTax": false,
          "starRating": 4,
          "rating": null,
          "propertyId": 6,
          "slug": "havelock-bay-resort"
        }
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 2,
        "pageCount": 3,
        "total": 6
      }
    }
  },
  "content.findOne#hotel-properties": {
    "data": {
      "id": 6,
      "name": "Havelock Bay Resort",
      "slug": "havelock-bay-resort",
      "star_rating": 4,
      "hotel_location": {
        "id": 24
      },
      "short_description": "Beach cottages under coconut palms, a short walk from Radhanagar beach.",
      "description": "<p>Beach cottages under coconut palms, a short walk from Radhanagar beach.</p><p>Steps from the beach · Dive centre on site · Fresh seafood grill.</p><p><em>Demo hotel.</em></p>",
      "cover_image": {
        "id": 25,
        "name": "hotel6.jpg",
        "alternativeText": "Havelock Bay Resort (demo image)",
        "caption": null,
        "width": 1600,
        "height": 1000,
        "mime": "image/jpeg",
        "ext": ".jpg",
        "size": 40894,
        "url": "/uploads/dummy/dummy-hotel6-b3c07e.jpg",
        "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
        "folderId": null,
        "kind": "image",
        "createdAt": "2026-12-12T13:17:36.000Z",
        "updatedAt": "2026-12-12T13:17:36.000Z",
        "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-hotel6-b3c07e.jpg",
        "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
        "formats": {
          "thumbnail": {
            "url": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
            "width": 245,
            "height": 156,
            "size": 2802,
            "mime": "image/webp",
            "label": "Thumbnail"
          },
          "small": {
            "url": "/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
            "width": 500,
            "height": 313,
            "size": 4984,
            "mime": "image/webp",
            "label": "Small"
          },
          "medium": {
            "url": "/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
            "width": 750,
            "height": 469,
            "size": 7306,
            "mime": "image/webp",
            "label": "Medium"
          },
          "large": {
            "url": "/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
            "width": 1000,
            "height": 625,
            "size": 9364,
            "mime": "image/webp",
            "label": "Large"
          }
        },
        "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp 500w,…",
        "focalPoint": null
      },
      "gallery": [
        {
          "id": 25,
          "name": "hotel6.jpg",
          "alternativeText": "Havelock Bay Resort (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 40894,
          "url": "/uploads/dummy/dummy-hotel6-b3c07e.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:36.000Z",
          "updatedAt": "2026-12-12T13:17:36.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-hotel6-b3c07e.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
              "width": 245,
              "height": 156,
              "size": 2802,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
              "width": 500,
              "height": 313,
              "size": 4984,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
              "width": 750,
              "height": 469,
              "size": 7306,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
              "width": 1000,
              "height": 625,
              "size": 9364,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp 500w,…",
          "focalPoint": null
        }
      ],
      "rooms": [
        {
          "name": "Sea View Cottage",
          "category": "Cottage",
          "bed_type": "King bed",
          "beds": 1,
          "view": "Sea view",
          "size_sqft": null,
          "description": "Sea View Cottage with sea view.",
          "smoking": false,
          "active": true,
          "inventory": {
            "total_rooms": 10,
            "room_numbers": null,
            "base_occupancy": 2,
            "max_adults": 3,
            "max_children": 2,
            "max_occupancy": 4,
            "extra_adult_price": 1200,
            "extra_child_price": 600,
            "overbook_limit": null
          },
          "media": {
            "photos": [
              {
                "id": 29,
                "name": "room.jpg",
                "alternativeText": "Deluxe Room (demo image)",
                "caption": null,
                "width": 1600,
                "height": 1000,
                "mime": "image/jpeg",
                "ext": ".jpg",
                "size": 27554,
                "url": "/uploads/dummy/dummy-room-01e570.jpg",
                "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                "folderId": null,
                "kind": "image",
                "createdAt": "2026-12-12T13:17:36.000Z",
                "updatedAt": "2026-12-12T13:17:36.000Z",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-room-01e570.jpg",
                "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                "formats": {
                  "thumbnail": {
                    "url": "/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                    "width": 245,
                    "height": 156,
                    "size": 1110,
                    "mime": "image/webp",
                    "label": "Thumbnail"
                  },
                  "small": {
                    "url": "/uploads/dummy/formats/small_dummy-room-01e570.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-room-01e570.webp",
                    "width": 500,
                    "height": 313,
                    "size": 2190,
                    "mime": "image/webp",
                    "label": "Small"
                  },
                  "medium": {
                    "url": "/uploads/dummy/formats/medium_dummy-room-01e570.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-room-01e570.webp",
                    "width": 750,
                    "height": 469,
                    "size": 3544,
                    "mime": "image/webp",
                    "label": "Medium"
                  },
                  "large": {
                    "url": "/uploads/dummy/formats/large_dummy-room-01e570.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-room-01e570.webp",
                    "width": 1000,
                    "height": 625,
                    "size": 4852,
                    "mime": "image/webp",
                    "label": "Large"
                  }
                },
                "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-room-01e570.webp 500w, https://cms.example.com/uploads/dummy/formats/medium_dummy-room-01e570.webp…",
                "focalPoint": null
              }
            ],
            "amenities": [
              "Air conditioning",
              "TV",
              "Wi-Fi",
              "Tea / coffee maker",
              "Hot water"
            ]
          },
          "rate_plans": [
            {
              "name": "Room only",
              "meal_plan": "Room only (EP)",
              "ac_type": "AC",
              "base_rate": 7400,
              "weekend_rate": 8600,
              "weekend_days": [
                "Fri",
                "Sat"
              ],
              "date_prices": [],
              "payment": "Pay at the hotel (no prepayment)",
              "deposit_percent": null,
              "refundable": true,
              "free_cancel_days": 2,
              "cancel_fee_percent": 100,
              "min_stay": 1,
              "max_stay": null,
              "min_advance_days": 0,
              "max_advance_days": null,
              "active": true,
              "rate_plan_id": 19
            }
          ],
          "room_id": 10
        }
      ],
      "location": {
        "address": "Demo Road, Havelock Island",
        "landmark": "Near Radhanagar Beach",
        "city": "Havelock Island",
        "state": "Andaman & Nicobar",
        "postcode": "744211",
        "country": "IN",
        "latitude": 11.9761,
        "longitude": 92.9876,
        "map_url": null
      },
      "contact": {
        "phone": "+91 90000 01006",
        "whatsapp": "+91 90000 01006",
        "email": "stay.havelockisland@example.com",
        "website": "https://tripquickly.example",
        "gstin": null
      },
      "policies": {
        "check_in_time": "13:00:00",
        "check_out_time": "11:00:00",
        "child_max_age": 12,
        "cancellation_policy": "Free cancellation up to 2 days before check-in.",
        "children_policy": "Children under 6 stay free with existing beds.",
        "id_proof": "Government photo ID for every adult.",
        "pets_policy": "Pets are not allowed.",
        "other_rules": null,
        "couple_friendly": true,
        "local_id_allowed": false,
        "smoking_allowed": false
      },
      "amenities": {
        "hotel_amenities": [
          "Free Wi-Fi",
          "Restaurant",
          "Bar",
          "Power backup"
        ],
        "other_amenities": "Bonfire on request · Travel desk"
      },
      "highlights": [
        {
          "text": "Steps from the beach"
        }
      ],
      "nearby": [
        {
          "name": "Radhanagar Beach",
          "type": "Attraction",
          "distance_km": 0.6
        }
      ],
      "seo": {
        "meta_title": "Havelock Bay Resort | Trip Quickly",
        "meta_description": "Beach cottages under coconut palms, a short walk from Radhanagar beach.",
        "keywords": null,
        "canonical_url": null,
        "og_image": {
          "id": 25,
          "name": "hotel6.jpg",
          "alternativeText": "Havelock Bay Resort (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 40894,
          "url": "/uploads/dummy/dummy-hotel6-b3c07e.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:36.000Z",
          "updatedAt": "2026-12-12T13:17:36.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-hotel6-b3c07e.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
              "width": 245,
              "height": 156,
              "size": 2802,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
              "width": 500,
              "height": 313,
              "size": 4984,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
              "width": 750,
              "height": 469,
              "size": 7306,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
              "width": 1000,
              "height": 625,
              "size": 9364,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp 500w,…",
          "focalPoint": null
        },
        "no_index": false
      },
      "stay_packages": [
        {
          "name": "Honeymoon package",
          "description": "Cake, flower bed decoration and a candle-light dinner",
          "price": 3500,
          "charge": "Per stay",
          "max_quantity": 1,
          "gst_percent": 18,
          "image": {
            "id": 25,
            "name": "hotel6.jpg",
            "alternativeText": "Havelock Bay Resort (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 40894,
            "url": "/uploads/dummy/dummy-hotel6-b3c07e.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:36.000Z",
            "updatedAt": "2026-12-12T13:17:36.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-hotel6-b3c07e.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-hotel6-b3c07e.webp",
                "width": 245,
                "height": 156,
                "size": 2802,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp",
                "width": 500,
                "height": 313,
                "size": 4984,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-hotel6-b3c07e.webp",
                "width": 750,
                "height": 469,
                "size": 7306,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-hotel6-b3c07e.webp",
                "width": 1000,
                "height": 625,
                "size": 9364,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-hotel6-b3c07e.webp 500w,…",
            "focalPoint": null
          },
          "active": true
        }
      ],
      "author": {
        "id": 1
      },
      "status": "published",
      "publishedAt": "2026-12-12T13:17:42.000Z",
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-12T13:17:42.000Z",
      "updatedAt": "2026-12-12T13:17:42.000Z",
      "pricing": {
        "per": "night",
        "bookable": true,
        "price": 7400,
        "priceSplit": {
          "price": 7400,
          "tax": 370,
          "total": 7770,
          "taxRate": 5
        },
        "onSale": false,
        "activeSale": null,
        "sales": [],
        "percentageOfSales": null,
        "salesPriceSplit": null,
        "currency": "INR",
        "pricesIncludeTax": false,
        "starRating": 4,
        "rating": null,
        "propertyId": 6,
        "slug": "havelock-bay-resort"
      }
    },
    "meta": {}
  },
  "content.find#homestays-villas": {
    "data": [
      {
        "id": 3,
        "name": "Munnar Spice Homestay",
        "slug": "munnar-spice-homestay",
        "star_rating": 3,
        "homestay_location": {
          "id": 8
        },
        "short_description": "Rooms on a cardamom and pepper plantation, with plantation tours by the owners.",
        "description": "<p>Rooms on a cardamom and pepper plantation, with plantation tours by the owners.</p><p>Spice plantation tour · Kerala breakfast · Tea-garden…",
        "cover_image": {
          "id": 28,
          "name": "homestay3.jpg",
          "alternativeText": "Munnar Spice Homestay (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 47729,
          "url": "/uploads/dummy/dummy-homestay3-a12f20.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:36.000Z",
          "updatedAt": "2026-12-12T13:17:36.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-homestay3-a12f20.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
              "width": 245,
              "height": 156,
              "size": 2538,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp",
              "width": 500,
              "height": 313,
              "size": 5566,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-homestay3-a12f20.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-homestay3-a12f20.webp",
              "width": 750,
              "height": 469,
              "size": 8834,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-homestay3-a12f20.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-homestay3-a12f20.webp",
              "width": 1000,
              "height": 625,
              "size": 12282,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp 500w,…",
          "focalPoint": null
        },
        "gallery": [
          {
            "id": 28,
            "name": "homestay3.jpg",
            "alternativeText": "Munnar Spice Homestay (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 47729,
            "url": "/uploads/dummy/dummy-homestay3-a12f20.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:36.000Z",
            "updatedAt": "2026-12-12T13:17:36.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-homestay3-a12f20.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
                "width": 245,
                "height": 156,
                "size": 2538,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp",
                "width": 500,
                "height": 313,
                "size": 5566,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-homestay3-a12f20.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-homestay3-a12f20.webp",
                "width": 750,
                "height": 469,
                "size": 8834,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-homestay3-a12f20.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-homestay3-a12f20.webp",
                "width": 1000,
                "height": 625,
                "size": 12282,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp 500w,…",
            "focalPoint": null
          }
        ],
        "rooms": [
          {
            "name": "Plantation Room",
            "category": "Standard",
            "bed_type": "Double bed",
            "beds": 1,
            "view": "Garden view",
            "size_sqft": null,
            "description": "Plantation Room — Rooms on a cardamom and pepper plantation, with plantation tours by the owners.",
            "smoking": false,
            "active": true,
            "inventory": {
              "total_rooms": 4,
              "room_numbers": null,
              "base_occupancy": 2,
              "max_adults": 3,
              "max_children": 2,
              "max_occupancy": 4,
              "extra_adult_price": 800,
              "extra_child_price": 400,
              "overbook_limit": null
            },
            "media": {
              "photos": [
                {
                  "id": 29,
                  "name": "room.jpg",
                  "alternativeText": "Deluxe Room (demo image)",
                  "caption": null,
                  "width": 1600,
                  "height": 1000,
                  "mime": "image/jpeg",
                  "ext": ".jpg",
                  "size": 27554,
                  "url": "/uploads/dummy/dummy-room-01e570.jpg",
                  "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                  "folderId": null,
                  "kind": "image",
                  "createdAt": "2026-12-12T13:17:36.000Z",
                  "updatedAt": "2026-12-12T13:17:36.000Z",
                  "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-room-01e570.jpg",
                  "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                  "formats": {
                    "thumbnail": {
                      "url": "/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                      "width": 245,
                      "height": 156,
                      "size": 1110,
                      "mime": "image/webp",
                      "label": "Thumbnail"
                    },
                    "small": {
                      "url": "/uploads/dummy/formats/small_dummy-room-01e570.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-room-01e570.webp",
                      "width": 500,
                      "height": 313,
                      "size": 2190,
                      "mime": "image/webp",
                      "label": "Small"
                    },
                    "medium": {
                      "url": "/uploads/dummy/formats/medium_dummy-room-01e570.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-room-01e570.webp",
                      "width": 750,
                      "height": 469,
                      "size": 3544,
                      "mime": "image/webp",
                      "label": "Medium"
                    },
                    "large": {
                      "url": "/uploads/dummy/formats/large_dummy-room-01e570.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-room-01e570.webp",
                      "width": 1000,
                      "height": 625,
                      "size": 4852,
                      "mime": "image/webp",
                      "label": "Large"
                    }
                  },
                  "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-room-01e570.webp 500w, https://cms.example.com/uploads/dummy/formats/medium_dummy-room-01e570.webp…",
                  "focalPoint": null
                }
              ],
              "amenities": [
                "Wi-Fi",
                "Hot water"
              ]
            },
            "rate_plans": [
              {
                "name": "Room only",
                "meal_plan": "Room only (EP)",
                "ac_type": "Non AC",
                "base_rate": 2600,
                "weekend_rate": 3000,
                "weekend_days": [
                  "Fri",
                  "Sat"
                ],
                "date_prices": [],
                "payment": "Pay at the hotel (no prepayment)",
                "deposit_percent": null,
                "refundable": true,
                "free_cancel_days": 3,
                "cancel_fee_percent": 100,
                "min_stay": 1,
                "max_stay": null,
                "min_advance_days": 0,
                "max_advance_days": null,
                "active": true,
                "rate_plan_id": 27
              }
            ],
            "room_id": 14
          }
        ],
        "location": {
          "address": "Demo Lane, Munnar",
          "landmark": null,
          "city": "Munnar",
          "state": "Kerala",
          "postcode": "685612",
          "country": "IN",
          "latitude": 10.0889,
          "longitude": 77.0595,
          "map_url": null
        },
        "contact": {
          "phone": "+91 90000 12003",
          "whatsapp": null,
          "email": "host.munnar@example.com",
          "website": null,
          "gstin": null
        },
        "policies": {
          "check_in_time": "12:00:00",
          "check_out_time": "10:00:00",
          "child_max_age": 10,
          "cancellation_policy": "Free cancellation up to 3 days before check-in.",
          "children_policy": null,
          "id_proof": "Government photo ID for every adult.",
          "pets_policy": null,
          "other_rules": null,
          "couple_friendly": true,
          "local_id_allowed": true,
          "smoking_allowed": false
        },
        "amenities": {
          "hotel_amenities": [
            "Free Wi-Fi",
            "Free parking",
            "Restaurant"
          ],
          "other_amenities": "Home-cooked meals on request"
        },
        "highlights": [
          {
            "text": "Spice plantation tour"
          }
        ],
        "nearby": [
          {
            "name": "Tea Museum",
            "type": "Attraction",
            "distance_km": 3.5
          }
        ],
        "seo": {
          "meta_title": "Munnar Spice Homestay | Trip Quickly",
          "meta_description": "Rooms on a cardamom and pepper plantation, with plantation tours by the owners.",
          "keywords": null,
          "canonical_url": null,
          "og_image": {
            "id": 28,
            "name": "homestay3.jpg",
            "alternativeText": "Munnar Spice Homestay (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 47729,
            "url": "/uploads/dummy/dummy-homestay3-a12f20.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:36.000Z",
            "updatedAt": "2026-12-12T13:17:36.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-homestay3-a12f20.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
                "width": 245,
                "height": 156,
                "size": 2538,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp",
                "width": 500,
                "height": 313,
                "size": 5566,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-homestay3-a12f20.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-homestay3-a12f20.webp",
                "width": 750,
                "height": 469,
                "size": 8834,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-homestay3-a12f20.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-homestay3-a12f20.webp",
                "width": 1000,
                "height": 625,
                "size": 12282,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp 500w,…",
            "focalPoint": null
          },
          "no_index": false
        },
        "stay_packages": null,
        "author": {
          "id": 1
        },
        "status": "published",
        "publishedAt": "2026-12-12T13:17:43.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:43.000Z",
        "updatedAt": "2026-12-12T13:17:43.000Z",
        "pricing": {
          "per": "night",
          "bookable": true,
          "price": 2600,
          "priceSplit": {
            "price": 2600,
            "tax": 130,
            "total": 2730,
            "taxRate": 5
          },
          "onSale": false,
          "activeSale": null,
          "sales": [],
          "percentageOfSales": null,
          "salesPriceSplit": null,
          "currency": "INR",
          "pricesIncludeTax": false,
          "starRating": 3,
          "rating": null,
          "propertyId": 9,
          "slug": "munnar-spice-homestay"
        }
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 2,
        "pageCount": 2,
        "total": 3
      }
    }
  },
  "content.findOne#homestays-villas": {
    "data": {
      "id": 3,
      "name": "Munnar Spice Homestay",
      "slug": "munnar-spice-homestay",
      "star_rating": 3,
      "homestay_location": {
        "id": 8
      },
      "short_description": "Rooms on a cardamom and pepper plantation, with plantation tours by the owners.",
      "description": "<p>Rooms on a cardamom and pepper plantation, with plantation tours by the owners.</p><p>Spice plantation tour · Kerala breakfast · Tea-garden…",
      "cover_image": {
        "id": 28,
        "name": "homestay3.jpg",
        "alternativeText": "Munnar Spice Homestay (demo image)",
        "caption": null,
        "width": 1600,
        "height": 1000,
        "mime": "image/jpeg",
        "ext": ".jpg",
        "size": 47729,
        "url": "/uploads/dummy/dummy-homestay3-a12f20.jpg",
        "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
        "folderId": null,
        "kind": "image",
        "createdAt": "2026-12-12T13:17:36.000Z",
        "updatedAt": "2026-12-12T13:17:36.000Z",
        "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-homestay3-a12f20.jpg",
        "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
        "formats": {
          "thumbnail": {
            "url": "/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
            "width": 245,
            "height": 156,
            "size": 2538,
            "mime": "image/webp",
            "label": "Thumbnail"
          },
          "small": {
            "url": "/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp",
            "width": 500,
            "height": 313,
            "size": 5566,
            "mime": "image/webp",
            "label": "Small"
          },
          "medium": {
            "url": "/uploads/dummy/formats/medium_dummy-homestay3-a12f20.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-homestay3-a12f20.webp",
            "width": 750,
            "height": 469,
            "size": 8834,
            "mime": "image/webp",
            "label": "Medium"
          },
          "large": {
            "url": "/uploads/dummy/formats/large_dummy-homestay3-a12f20.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-homestay3-a12f20.webp",
            "width": 1000,
            "height": 625,
            "size": 12282,
            "mime": "image/webp",
            "label": "Large"
          }
        },
        "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp 500w,…",
        "focalPoint": null
      },
      "gallery": [
        {
          "id": 28,
          "name": "homestay3.jpg",
          "alternativeText": "Munnar Spice Homestay (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 47729,
          "url": "/uploads/dummy/dummy-homestay3-a12f20.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:36.000Z",
          "updatedAt": "2026-12-12T13:17:36.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-homestay3-a12f20.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
              "width": 245,
              "height": 156,
              "size": 2538,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp",
              "width": 500,
              "height": 313,
              "size": 5566,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-homestay3-a12f20.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-homestay3-a12f20.webp",
              "width": 750,
              "height": 469,
              "size": 8834,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-homestay3-a12f20.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-homestay3-a12f20.webp",
              "width": 1000,
              "height": 625,
              "size": 12282,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp 500w,…",
          "focalPoint": null
        }
      ],
      "rooms": [
        {
          "name": "Plantation Room",
          "category": "Standard",
          "bed_type": "Double bed",
          "beds": 1,
          "view": "Garden view",
          "size_sqft": null,
          "description": "Plantation Room — Rooms on a cardamom and pepper plantation, with plantation tours by the owners.",
          "smoking": false,
          "active": true,
          "inventory": {
            "total_rooms": 4,
            "room_numbers": null,
            "base_occupancy": 2,
            "max_adults": 3,
            "max_children": 2,
            "max_occupancy": 4,
            "extra_adult_price": 800,
            "extra_child_price": 400,
            "overbook_limit": null
          },
          "media": {
            "photos": [
              {
                "id": 29,
                "name": "room.jpg",
                "alternativeText": "Deluxe Room (demo image)",
                "caption": null,
                "width": 1600,
                "height": 1000,
                "mime": "image/jpeg",
                "ext": ".jpg",
                "size": 27554,
                "url": "/uploads/dummy/dummy-room-01e570.jpg",
                "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                "folderId": null,
                "kind": "image",
                "createdAt": "2026-12-12T13:17:36.000Z",
                "updatedAt": "2026-12-12T13:17:36.000Z",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-room-01e570.jpg",
                "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                "formats": {
                  "thumbnail": {
                    "url": "/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-room-01e570.webp",
                    "width": 245,
                    "height": 156,
                    "size": 1110,
                    "mime": "image/webp",
                    "label": "Thumbnail"
                  },
                  "small": {
                    "url": "/uploads/dummy/formats/small_dummy-room-01e570.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-room-01e570.webp",
                    "width": 500,
                    "height": 313,
                    "size": 2190,
                    "mime": "image/webp",
                    "label": "Small"
                  },
                  "medium": {
                    "url": "/uploads/dummy/formats/medium_dummy-room-01e570.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-room-01e570.webp",
                    "width": 750,
                    "height": 469,
                    "size": 3544,
                    "mime": "image/webp",
                    "label": "Medium"
                  },
                  "large": {
                    "url": "/uploads/dummy/formats/large_dummy-room-01e570.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-room-01e570.webp",
                    "width": 1000,
                    "height": 625,
                    "size": 4852,
                    "mime": "image/webp",
                    "label": "Large"
                  }
                },
                "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-room-01e570.webp 500w, https://cms.example.com/uploads/dummy/formats/medium_dummy-room-01e570.webp…",
                "focalPoint": null
              }
            ],
            "amenities": [
              "Wi-Fi",
              "Hot water"
            ]
          },
          "rate_plans": [
            {
              "name": "Room only",
              "meal_plan": "Room only (EP)",
              "ac_type": "Non AC",
              "base_rate": 2600,
              "weekend_rate": 3000,
              "weekend_days": [
                "Fri",
                "Sat"
              ],
              "date_prices": [],
              "payment": "Pay at the hotel (no prepayment)",
              "deposit_percent": null,
              "refundable": true,
              "free_cancel_days": 3,
              "cancel_fee_percent": 100,
              "min_stay": 1,
              "max_stay": null,
              "min_advance_days": 0,
              "max_advance_days": null,
              "active": true,
              "rate_plan_id": 27
            }
          ],
          "room_id": 14
        }
      ],
      "location": {
        "address": "Demo Lane, Munnar",
        "landmark": null,
        "city": "Munnar",
        "state": "Kerala",
        "postcode": "685612",
        "country": "IN",
        "latitude": 10.0889,
        "longitude": 77.0595,
        "map_url": null
      },
      "contact": {
        "phone": "+91 90000 12003",
        "whatsapp": null,
        "email": "host.munnar@example.com",
        "website": null,
        "gstin": null
      },
      "policies": {
        "check_in_time": "12:00:00",
        "check_out_time": "10:00:00",
        "child_max_age": 10,
        "cancellation_policy": "Free cancellation up to 3 days before check-in.",
        "children_policy": null,
        "id_proof": "Government photo ID for every adult.",
        "pets_policy": null,
        "other_rules": null,
        "couple_friendly": true,
        "local_id_allowed": true,
        "smoking_allowed": false
      },
      "amenities": {
        "hotel_amenities": [
          "Free Wi-Fi",
          "Free parking",
          "Restaurant"
        ],
        "other_amenities": "Home-cooked meals on request"
      },
      "highlights": [
        {
          "text": "Spice plantation tour"
        }
      ],
      "nearby": [
        {
          "name": "Tea Museum",
          "type": "Attraction",
          "distance_km": 3.5
        }
      ],
      "seo": {
        "meta_title": "Munnar Spice Homestay | Trip Quickly",
        "meta_description": "Rooms on a cardamom and pepper plantation, with plantation tours by the owners.",
        "keywords": null,
        "canonical_url": null,
        "og_image": {
          "id": 28,
          "name": "homestay3.jpg",
          "alternativeText": "Munnar Spice Homestay (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 47729,
          "url": "/uploads/dummy/dummy-homestay3-a12f20.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:36.000Z",
          "updatedAt": "2026-12-12T13:17:36.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-homestay3-a12f20.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-homestay3-a12f20.webp",
              "width": 245,
              "height": 156,
              "size": 2538,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp",
              "width": 500,
              "height": 313,
              "size": 5566,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-homestay3-a12f20.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-homestay3-a12f20.webp",
              "width": 750,
              "height": 469,
              "size": 8834,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-homestay3-a12f20.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-homestay3-a12f20.webp",
              "width": 1000,
              "height": 625,
              "size": 12282,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-homestay3-a12f20.webp 500w,…",
          "focalPoint": null
        },
        "no_index": false
      },
      "stay_packages": null,
      "author": {
        "id": 1
      },
      "status": "published",
      "publishedAt": "2026-12-12T13:17:43.000Z",
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-12T13:17:43.000Z",
      "updatedAt": "2026-12-12T13:17:43.000Z",
      "pricing": {
        "per": "night",
        "bookable": true,
        "price": 2600,
        "priceSplit": {
          "price": 2600,
          "tax": 130,
          "total": 2730,
          "taxRate": 5
        },
        "onSale": false,
        "activeSale": null,
        "sales": [],
        "percentageOfSales": null,
        "salesPriceSplit": null,
        "currency": "INR",
        "pricesIncludeTax": false,
        "starRating": 3,
        "rating": null,
        "propertyId": 9,
        "slug": "munnar-spice-homestay"
      }
    },
    "meta": {}
  },
  "content.find#package-categories": {
    "data": [
      {
        "id": 23,
        "name": "Wildlife",
        "slug": "wildlife",
        "parent": null,
        "level": 1,
        "full_path": "Wildlife",
        "sort_order": 4,
        "short_description": "Tigers, rhinos and birds in India’s national parks.",
        "description": "<p>Tigers, rhinos and birds in India’s national parks.</p>",
        "image": {
          "id": 19,
          "name": "wildlife.jpg",
          "alternativeText": "Wildlife Safaris (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 46069,
          "url": "/uploads/dummy/dummy-wildlife-5749c2.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-wildlife-5749c2.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:34.000Z",
          "updatedAt": "2026-12-12T13:17:34.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-wildlife-5749c2.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-wildlife-5749c2.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-wildlife-5749c2.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-wildlife-5749c2.webp",
              "width": 245,
              "height": 156,
              "size": 2348,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-wildlife-5749c2.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-wildlife-5749c2.webp",
              "width": 500,
              "height": 313,
              "size": 5158,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-wildlife-5749c2.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-wildlife-5749c2.webp",
              "width": 750,
              "height": 469,
              "size": 8246,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-wildlife-5749c2.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-wildlife-5749c2.webp",
              "width": 1000,
              "height": 625,
              "size": 11790,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-wildlife-5749c2.webp 500w,…",
          "focalPoint": null
        },
        "seo": {
          "meta_title": "Wildlife packages | Trip Quickly",
          "meta_description": "Tigers, rhinos and birds in India’s national parks.",
          "keywords": null,
          "canonical_url": null,
          "og_image": {
            "id": 19,
            "name": "wildlife.jpg",
            "alternativeText": "Wildlife Safaris (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 46069,
            "url": "/uploads/dummy/dummy-wildlife-5749c2.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-wildlife-5749c2.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:34.000Z",
            "updatedAt": "2026-12-12T13:17:34.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-wildlife-5749c2.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-wildlife-5749c2.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-wildlife-5749c2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-wildlife-5749c2.webp",
                "width": 245,
                "height": 156,
                "size": 2348,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-wildlife-5749c2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-wildlife-5749c2.webp",
                "width": 500,
                "height": 313,
                "size": 5158,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-wildlife-5749c2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-wildlife-5749c2.webp",
                "width": 750,
                "height": 469,
                "size": 8246,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-wildlife-5749c2.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-wildlife-5749c2.webp",
                "width": 1000,
                "height": 625,
                "size": 11790,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-wildlife-5749c2.webp 500w,…",
            "focalPoint": null
          },
          "no_index": false
        },
        "status": "published",
        "publishedAt": "2026-12-12T13:17:39.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:39.000Z",
        "updatedAt": "2026-12-12T13:17:39.000Z"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 2,
        "pageCount": 12,
        "total": 23
      }
    }
  },
  "content.findOne#package-categories": {
    "data": {
      "id": 23,
      "name": "Wildlife",
      "slug": "wildlife",
      "parent": null,
      "level": 1,
      "full_path": "Wildlife",
      "sort_order": 4,
      "short_description": "Tigers, rhinos and birds in India’s national parks.",
      "description": "<p>Tigers, rhinos and birds in India’s national parks.</p>",
      "image": {
        "id": 19,
        "name": "wildlife.jpg",
        "alternativeText": "Wildlife Safaris (demo image)",
        "caption": null,
        "width": 1600,
        "height": 1000,
        "mime": "image/jpeg",
        "ext": ".jpg",
        "size": 46069,
        "url": "/uploads/dummy/dummy-wildlife-5749c2.jpg",
        "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-wildlife-5749c2.webp",
        "folderId": null,
        "kind": "image",
        "createdAt": "2026-12-12T13:17:34.000Z",
        "updatedAt": "2026-12-12T13:17:34.000Z",
        "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-wildlife-5749c2.jpg",
        "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-wildlife-5749c2.webp",
        "formats": {
          "thumbnail": {
            "url": "/uploads/dummy/formats/thumbnail_dummy-wildlife-5749c2.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-wildlife-5749c2.webp",
            "width": 245,
            "height": 156,
            "size": 2348,
            "mime": "image/webp",
            "label": "Thumbnail"
          },
          "small": {
            "url": "/uploads/dummy/formats/small_dummy-wildlife-5749c2.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-wildlife-5749c2.webp",
            "width": 500,
            "height": 313,
            "size": 5158,
            "mime": "image/webp",
            "label": "Small"
          },
          "medium": {
            "url": "/uploads/dummy/formats/medium_dummy-wildlife-5749c2.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-wildlife-5749c2.webp",
            "width": 750,
            "height": 469,
            "size": 8246,
            "mime": "image/webp",
            "label": "Medium"
          },
          "large": {
            "url": "/uploads/dummy/formats/large_dummy-wildlife-5749c2.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-wildlife-5749c2.webp",
            "width": 1000,
            "height": 625,
            "size": 11790,
            "mime": "image/webp",
            "label": "Large"
          }
        },
        "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-wildlife-5749c2.webp 500w,…",
        "focalPoint": null
      },
      "seo": {
        "meta_title": "Wildlife packages | Trip Quickly",
        "meta_description": "Tigers, rhinos and birds in India’s national parks.",
        "keywords": null,
        "canonical_url": null,
        "og_image": {
          "id": 19,
          "name": "wildlife.jpg",
          "alternativeText": "Wildlife Safaris (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 46069,
          "url": "/uploads/dummy/dummy-wildlife-5749c2.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-wildlife-5749c2.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:34.000Z",
          "updatedAt": "2026-12-12T13:17:34.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-wildlife-5749c2.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-wildlife-5749c2.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-wildlife-5749c2.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-wildlife-5749c2.webp",
              "width": 245,
              "height": 156,
              "size": 2348,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-wildlife-5749c2.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-wildlife-5749c2.webp",
              "width": 500,
              "height": 313,
              "size": 5158,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-wildlife-5749c2.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-wildlife-5749c2.webp",
              "width": 750,
              "height": 469,
              "size": 8246,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-wildlife-5749c2.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-wildlife-5749c2.webp",
              "width": 1000,
              "height": 625,
              "size": 11790,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-wildlife-5749c2.webp 500w,…",
          "focalPoint": null
        },
        "no_index": false
      },
      "status": "published",
      "publishedAt": "2026-12-12T13:17:39.000Z",
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-12T13:17:39.000Z",
      "updatedAt": "2026-12-12T13:17:39.000Z"
    },
    "meta": {}
  },
  "content.find#destinations": {
    "data": [
      {
        "id": 66,
        "name": "Maafushi",
        "slug": "maafushi",
        "level": "Place",
        "parent": {
          "id": 65
        },
        "code": null,
        "region": "International",
        "full_path": "Maldives › Malé Atolls › Kaafu Atoll › Maafushi",
        "short_description": "Maafushi — tours, hotels and travel tips.",
        "description": "<p>Discover Maafushi with Trip Quickly.</p>",
        "image": {
          "id": 15,
          "name": "maldives.jpg",
          "alternativeText": "Maldives Water Villas (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 31888,
          "url": "/uploads/dummy/dummy-maldives-1eb4c4.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:33.000Z",
          "updatedAt": "2026-12-12T13:17:33.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-maldives-1eb4c4.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
              "width": 245,
              "height": 156,
              "size": 1530,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp",
              "width": 500,
              "height": 313,
              "size": 3446,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-maldives-1eb4c4.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-maldives-1eb4c4.webp",
              "width": 750,
              "height": 469,
              "size": 5678,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-maldives-1eb4c4.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-maldives-1eb4c4.webp",
              "width": 1000,
              "height": 625,
              "size": 8056,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp 500w,…",
          "focalPoint": null
        },
        "gallery": [
          {
            "id": 15,
            "name": "maldives.jpg",
            "alternativeText": "Maldives Water Villas (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 31888,
            "url": "/uploads/dummy/dummy-maldives-1eb4c4.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:33.000Z",
            "updatedAt": "2026-12-12T13:17:33.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-maldives-1eb4c4.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
                "width": 245,
                "height": 156,
                "size": 1530,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp",
                "width": 500,
                "height": 313,
                "size": 3446,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-maldives-1eb4c4.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-maldives-1eb4c4.webp",
                "width": 750,
                "height": 469,
                "size": 5678,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-maldives-1eb4c4.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-maldives-1eb4c4.webp",
                "width": 1000,
                "height": 625,
                "size": 8056,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp 500w,…",
            "focalPoint": null
          }
        ],
        "seo": {
          "meta_title": "Maafushi | Trip Quickly",
          "meta_description": null,
          "keywords": null,
          "canonical_url": null,
          "og_image": {
            "id": 15,
            "name": "maldives.jpg",
            "alternativeText": "Maldives Water Villas (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 31888,
            "url": "/uploads/dummy/dummy-maldives-1eb4c4.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:33.000Z",
            "updatedAt": "2026-12-12T13:17:33.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-maldives-1eb4c4.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
                "width": 245,
                "height": 156,
                "size": 1530,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp",
                "width": 500,
                "height": 313,
                "size": 3446,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-maldives-1eb4c4.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-maldives-1eb4c4.webp",
                "width": 750,
                "height": 469,
                "size": 5678,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-maldives-1eb4c4.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-maldives-1eb4c4.webp",
                "width": 1000,
                "height": 625,
                "size": 8056,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp 500w,…",
            "focalPoint": null
          },
          "no_index": false
        },
        "status": "published",
        "publishedAt": "2026-12-12T13:17:38.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:38.000Z",
        "updatedAt": "2026-12-12T13:17:38.000Z"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 2,
        "pageCount": 33,
        "total": 66
      }
    }
  },
  "content.findOne#destinations": {
    "data": {
      "id": 66,
      "name": "Maafushi",
      "slug": "maafushi",
      "level": "Place",
      "parent": {
        "id": 65
      },
      "code": null,
      "region": "International",
      "full_path": "Maldives › Malé Atolls › Kaafu Atoll › Maafushi",
      "short_description": "Maafushi — tours, hotels and travel tips.",
      "description": "<p>Discover Maafushi with Trip Quickly.</p>",
      "image": {
        "id": 15,
        "name": "maldives.jpg",
        "alternativeText": "Maldives Water Villas (demo image)",
        "caption": null,
        "width": 1600,
        "height": 1000,
        "mime": "image/jpeg",
        "ext": ".jpg",
        "size": 31888,
        "url": "/uploads/dummy/dummy-maldives-1eb4c4.jpg",
        "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
        "folderId": null,
        "kind": "image",
        "createdAt": "2026-12-12T13:17:33.000Z",
        "updatedAt": "2026-12-12T13:17:33.000Z",
        "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-maldives-1eb4c4.jpg",
        "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
        "formats": {
          "thumbnail": {
            "url": "/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
            "width": 245,
            "height": 156,
            "size": 1530,
            "mime": "image/webp",
            "label": "Thumbnail"
          },
          "small": {
            "url": "/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp",
            "width": 500,
            "height": 313,
            "size": 3446,
            "mime": "image/webp",
            "label": "Small"
          },
          "medium": {
            "url": "/uploads/dummy/formats/medium_dummy-maldives-1eb4c4.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-maldives-1eb4c4.webp",
            "width": 750,
            "height": 469,
            "size": 5678,
            "mime": "image/webp",
            "label": "Medium"
          },
          "large": {
            "url": "/uploads/dummy/formats/large_dummy-maldives-1eb4c4.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-maldives-1eb4c4.webp",
            "width": 1000,
            "height": 625,
            "size": 8056,
            "mime": "image/webp",
            "label": "Large"
          }
        },
        "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp 500w,…",
        "focalPoint": null
      },
      "gallery": [
        {
          "id": 15,
          "name": "maldives.jpg",
          "alternativeText": "Maldives Water Villas (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 31888,
          "url": "/uploads/dummy/dummy-maldives-1eb4c4.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:33.000Z",
          "updatedAt": "2026-12-12T13:17:33.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-maldives-1eb4c4.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
              "width": 245,
              "height": 156,
              "size": 1530,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp",
              "width": 500,
              "height": 313,
              "size": 3446,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-maldives-1eb4c4.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-maldives-1eb4c4.webp",
              "width": 750,
              "height": 469,
              "size": 5678,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-maldives-1eb4c4.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-maldives-1eb4c4.webp",
              "width": 1000,
              "height": 625,
              "size": 8056,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp 500w,…",
          "focalPoint": null
        }
      ],
      "seo": {
        "meta_title": "Maafushi | Trip Quickly",
        "meta_description": null,
        "keywords": null,
        "canonical_url": null,
        "og_image": {
          "id": 15,
          "name": "maldives.jpg",
          "alternativeText": "Maldives Water Villas (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 31888,
          "url": "/uploads/dummy/dummy-maldives-1eb4c4.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:33.000Z",
          "updatedAt": "2026-12-12T13:17:33.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-maldives-1eb4c4.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-maldives-1eb4c4.webp",
              "width": 245,
              "height": 156,
              "size": 1530,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp",
              "width": 500,
              "height": 313,
              "size": 3446,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-maldives-1eb4c4.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-maldives-1eb4c4.webp",
              "width": 750,
              "height": 469,
              "size": 5678,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-maldives-1eb4c4.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-maldives-1eb4c4.webp",
              "width": 1000,
              "height": 625,
              "size": 8056,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-maldives-1eb4c4.webp 500w,…",
          "focalPoint": null
        },
        "no_index": false
      },
      "status": "published",
      "publishedAt": "2026-12-12T13:17:38.000Z",
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-12T13:17:38.000Z",
      "updatedAt": "2026-12-12T13:17:38.000Z"
    },
    "meta": {}
  },
  "content.find#hotel-categories": {
    "data": [
      {
        "id": 21,
        "name": "Pilgrimage",
        "slug": "pilgrimage",
        "kind": "Theme",
        "parent": null,
        "level": 1,
        "full_path": "Pilgrimage",
        "sort_order": 210,
        "short_description": "Theme: Pilgrimage.",
        "description": "Theme: Pilgrimage.",
        "image": null,
        "status": "published",
        "publishedAt": "2026-12-12T13:17:40.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:40.000Z",
        "updatedAt": "2026-12-12T13:17:40.000Z"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 2,
        "pageCount": 11,
        "total": 21
      }
    }
  },
  "content.findOne#hotel-categories": {
    "data": {
      "id": 21,
      "name": "Pilgrimage",
      "slug": "pilgrimage",
      "kind": "Theme",
      "parent": null,
      "level": 1,
      "full_path": "Pilgrimage",
      "sort_order": 210,
      "short_description": "Theme: Pilgrimage.",
      "description": "Theme: Pilgrimage.",
      "image": null,
      "status": "published",
      "publishedAt": "2026-12-12T13:17:40.000Z",
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-12T13:17:40.000Z",
      "updatedAt": "2026-12-12T13:17:40.000Z"
    },
    "meta": {}
  },
  "content.find#hotel-locations": {
    "data": [
      {
        "id": 24,
        "name": "Havelock Island",
        "slug": "havelock-island",
        "kind": "City",
        "parent": {
          "id": 23
        },
        "level": 3,
        "full_path": "India › Andaman & Nicobar › Havelock Island",
        "destination": {
          "id": 33
        },
        "sort_order": 0,
        "short_description": "Hotels in Havelock Island.",
        "description": null,
        "image": null,
        "seo": null,
        "status": "published",
        "publishedAt": "2026-12-12T13:17:41.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:41.000Z",
        "updatedAt": "2026-12-12T13:17:41.000Z"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 2,
        "pageCount": 12,
        "total": 24
      }
    }
  },
  "content.findOne#hotel-locations": {
    "data": {
      "id": 24,
      "name": "Havelock Island",
      "slug": "havelock-island",
      "kind": "City",
      "parent": {
        "id": 23
      },
      "level": 3,
      "full_path": "India › Andaman & Nicobar › Havelock Island",
      "destination": {
        "id": 33
      },
      "sort_order": 0,
      "short_description": "Hotels in Havelock Island.",
      "description": null,
      "image": null,
      "seo": null,
      "status": "published",
      "publishedAt": "2026-12-12T13:17:41.000Z",
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-12T13:17:41.000Z",
      "updatedAt": "2026-12-12T13:17:41.000Z"
    },
    "meta": {}
  },
  "content.find#homestay-categories": {
    "data": [
      {
        "id": 9,
        "name": "Family",
        "slug": "family",
        "kind": "Theme",
        "parent": null,
        "level": 1,
        "full_path": "Family",
        "sort_order": 90,
        "short_description": "Theme: Family.",
        "description": null,
        "image": null,
        "status": "published",
        "publishedAt": "2026-12-12T13:17:43.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:43.000Z",
        "updatedAt": "2026-12-12T13:17:43.000Z"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 2,
        "pageCount": 5,
        "total": 9
      }
    }
  },
  "content.findOne#homestay-categories": {
    "data": {
      "id": 9,
      "name": "Family",
      "slug": "family",
      "kind": "Theme",
      "parent": null,
      "level": 1,
      "full_path": "Family",
      "sort_order": 90,
      "short_description": "Theme: Family.",
      "description": null,
      "image": null,
      "status": "published",
      "publishedAt": "2026-12-12T13:17:43.000Z",
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-12T13:17:43.000Z",
      "updatedAt": "2026-12-12T13:17:43.000Z"
    },
    "meta": {}
  },
  "content.find#homestay-locations": {
    "data": [
      {
        "id": 8,
        "name": "Munnar",
        "slug": "munnar",
        "kind": "City",
        "parent": {
          "id": 7
        },
        "level": 3,
        "full_path": "India › Kerala › Munnar",
        "destination": null,
        "sort_order": 0,
        "short_description": "Homestays & villas in Munnar.",
        "description": null,
        "image": null,
        "seo": null,
        "status": "published",
        "publishedAt": "2026-12-12T13:17:43.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:43.000Z",
        "updatedAt": "2026-12-12T13:17:43.000Z"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 2,
        "pageCount": 4,
        "total": 8
      }
    }
  },
  "content.findOne#homestay-locations": {
    "data": {
      "id": 8,
      "name": "Munnar",
      "slug": "munnar",
      "kind": "City",
      "parent": {
        "id": 7
      },
      "level": 3,
      "full_path": "India › Kerala › Munnar",
      "destination": null,
      "sort_order": 0,
      "short_description": "Homestays & villas in Munnar.",
      "description": null,
      "image": null,
      "seo": null,
      "status": "published",
      "publishedAt": "2026-12-12T13:17:43.000Z",
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-12T13:17:43.000Z",
      "updatedAt": "2026-12-12T13:17:43.000Z"
    },
    "meta": {}
  },
  "content.find#pages": {
    "data": [
      {
        "id": 1,
        "title": "Home",
        "slug": "home",
        "content": "<h2>Travel made quick</h2><p>Group tours, private trips and hotel stays across India and abroad.</p>",
        "sections": [
          {
            "__component": "website.tile-slider",
            "heading": "NORTH\nEAST\nTOUR",
            "tiles": [
              {
                "title": "Andaman",
                "image": {
                  "id": 42,
                  "name": "home-gt-andaman.jpg",
                  "alternativeText": null,
                  "caption": null,
                  "width": 250,
                  "height": 344,
                  "mime": "image/jpeg",
                  "ext": ".jpg",
                  "size": 36185,
                  "url": "/uploads/2026/12/website-home-gt-andaman-35a63559.jpg",
                  "thumbnailUrl": "/uploads/2026/12/formats/thumbnail_website-home-gt-andaman-35a63559.webp",
                  "folderId": 1,
                  "kind": "image",
                  "createdAt": "2026-12-17T02:54:31.000Z",
                  "updatedAt": "2026-12-17T02:54:31.000Z",
                  "absoluteUrl": "https://cms.example.com/uploads/2026/12/website-home-gt-andaman-35a63559.jpg",
                  "absoluteThumbnailUrl": "https://cms.example.com/uploads/2026/12/formats/thumbnail_website-home-gt-andaman-35a63559.webp",
                  "formats": {
                    "thumbnail": {
                      "url": "/uploads/2026/12/formats/thumbnail_website-home-gt-andaman-35a63559.webp",
                      "absoluteUrl": "https://cms.example.com/uploads/2026/12/formats/thumbnail_website-home-gt-andaman-35a63559.webp",
                      "width": 245,
                      "height": 156,
                      "size": 4992,
                      "mime": "image/webp",
                      "label": "Thumbnail"
                    }
                  },
                  "srcset": null,
                  "focalPoint": null
                },
                "text": null,
                "url": "#"
              }
            ]
          },
          {
            "__component": "website.faq",
            "heading": "Frequently Asked Questions",
            "items": [
              {
                "question": "Why should I book my holiday with Tripquickly.in?",
                "answer": "<p>As India’s leading online travel company, we combine deep local knowledge with a personal touch. Whether you choose a customized package designed to your specific interests or a fixed departure itinerary, we ensure every trip exceeds your expectations.</p>"
              }
            ]
          }
        ],
        "seo": {
          "meta_title": "Home | Trip Quickly",
          "meta_description": "Holiday packages, hotels and travel guides — plan, book and enjoy your next trip, quickly.",
          "keywords": null,
          "canonical_url": null,
          "og_image": null,
          "no_index": false
        },
        "status": "published",
        "publishedAt": "2026-12-12T13:17:41.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:41.000Z",
        "updatedAt": "2026-12-17T02:54:32.000Z"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 25,
        "pageCount": 1,
        "total": 19
      }
    }
  },
  "content.findOne#pages": {
    "data": {
      "id": 1,
      "title": "Home",
      "slug": "home",
      "content": "<h2>Travel made quick</h2><p>Group tours, private trips and hotel stays across India and abroad.</p>",
      "sections": [
        {
          "__component": "website.tile-slider",
          "heading": "NORTH\nEAST\nTOUR",
          "tiles": [
            {
              "title": "Andaman",
              "image": {
                "id": 42,
                "name": "home-gt-andaman.jpg",
                "alternativeText": null,
                "caption": null,
                "width": 250,
                "height": 344,
                "mime": "image/jpeg",
                "ext": ".jpg",
                "size": 36185,
                "url": "/uploads/2026/12/website-home-gt-andaman-35a63559.jpg",
                "thumbnailUrl": "/uploads/2026/12/formats/thumbnail_website-home-gt-andaman-35a63559.webp",
                "folderId": 1,
                "kind": "image",
                "createdAt": "2026-12-17T02:54:31.000Z",
                "updatedAt": "2026-12-17T02:54:31.000Z",
                "absoluteUrl": "https://cms.example.com/uploads/2026/12/website-home-gt-andaman-35a63559.jpg",
                "absoluteThumbnailUrl": "https://cms.example.com/uploads/2026/12/formats/thumbnail_website-home-gt-andaman-35a63559.webp",
                "formats": {
                  "thumbnail": {
                    "url": "/uploads/2026/12/formats/thumbnail_website-home-gt-andaman-35a63559.webp",
                    "absoluteUrl": "https://cms.example.com/uploads/2026/12/formats/thumbnail_website-home-gt-andaman-35a63559.webp",
                    "width": 245,
                    "height": 156,
                    "size": 4992,
                    "mime": "image/webp",
                    "label": "Thumbnail"
                  }
                },
                "srcset": null,
                "focalPoint": null
              },
              "text": null,
              "url": "#"
            }
          ]
        },
        {
          "__component": "website.faq",
          "heading": "Frequently Asked Questions",
          "items": [
            {
              "question": "Why should I book my holiday with Tripquickly.in?",
              "answer": "<p>As India’s leading online travel company, we combine deep local knowledge with a personal touch. Whether you choose a customized package designed to your specific interests or a fixed departure itinerary, we ensure every trip exceeds your expectations.</p>"
            }
          ]
        }
      ],
      "seo": {
        "meta_title": "Home | Trip Quickly",
        "meta_description": "Holiday packages, hotels and travel guides — plan, book and enjoy your next trip, quickly.",
        "keywords": null,
        "canonical_url": null,
        "og_image": null,
        "no_index": false
      },
      "status": "published",
      "publishedAt": "2026-12-12T13:17:41.000Z",
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-12T13:17:41.000Z",
      "updatedAt": "2026-12-17T02:54:32.000Z"
    },
    "meta": {}
  },
  "content.find": {
    "data": [
      {
        "id": 6,
        "title": "Sikkim Permits: A Simple Guide for First-Timers",
        "slug": "sikkim-permits-a-simple-guide-for-first-timers",
        "excerpt": "Which places need a permit, and how to get one in Gangtok.",
        "body": "<p>Indian travellers need a permit for Tsomgo Lake, Nathu La and North Sikkim. Your operator applies with your ID and two photos.</p>",
        "featured_image": {
          "id": 8,
          "name": "northeast.jpg",
          "alternativeText": "Sikkim & Meghalaya (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 41569,
          "url": "/uploads/dummy/dummy-northeast-f83ac3.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-northeast-f83ac3.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:32.000Z",
          "updatedAt": "2026-12-12T13:17:32.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-northeast-f83ac3.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-northeast-f83ac3.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-northeast-f83ac3.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-northeast-f83ac3.webp",
              "width": 245,
              "height": 156,
              "size": 2342,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-northeast-f83ac3.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-northeast-f83ac3.webp",
              "width": 500,
              "height": 313,
              "size": 4974,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-northeast-f83ac3.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-northeast-f83ac3.webp",
              "width": 750,
              "height": 469,
              "size": 8010,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-northeast-f83ac3.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-northeast-f83ac3.webp",
              "width": 1000,
              "height": 625,
              "size": 11046,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-northeast-f83ac3.webp 500w,…",
          "focalPoint": null
        },
        "author": {
          "id": 1
        },
        "tags": [
          "sikkim",
          "north-east",
          "guides"
        ],
        "seo": {
          "meta_title": "Sikkim Permits: A Simple Guide for First-Timers | Trip Quickly",
          "meta_description": "Which places need a permit, and how to get one in Gangtok.",
          "keywords": null,
          "canonical_url": null,
          "og_image": {
            "id": 8,
            "name": "northeast.jpg",
            "alternativeText": "Sikkim & Meghalaya (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 41569,
            "url": "/uploads/dummy/dummy-northeast-f83ac3.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-northeast-f83ac3.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:32.000Z",
            "updatedAt": "2026-12-12T13:17:32.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-northeast-f83ac3.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-northeast-f83ac3.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-northeast-f83ac3.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-northeast-f83ac3.webp",
                "width": 245,
                "height": 156,
                "size": 2342,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-northeast-f83ac3.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-northeast-f83ac3.webp",
                "width": 500,
                "height": 313,
                "size": 4974,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-northeast-f83ac3.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-northeast-f83ac3.webp",
                "width": 750,
                "height": 469,
                "size": 8010,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-northeast-f83ac3.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-northeast-f83ac3.webp",
                "width": 1000,
                "height": 625,
                "size": 11046,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-northeast-f83ac3.webp 500w,…",
            "focalPoint": null
          },
          "no_index": false
        },
        "status": "published",
        "publishedAt": "2026-12-12T13:17:41.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:41.000Z",
        "updatedAt": "2026-12-12T13:17:41.000Z"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 2,
        "pageCount": 3,
        "total": 6
      }
    }
  },
  "content.findOne": {
    "data": {
      "id": 6,
      "title": "Sikkim Permits: A Simple Guide for First-Timers",
      "slug": "sikkim-permits-a-simple-guide-for-first-timers",
      "excerpt": "Which places need a permit, and how to get one in Gangtok.",
      "body": "<p>Indian travellers need a permit for Tsomgo Lake, Nathu La and North Sikkim. Your operator applies with your ID and two photos.</p>",
      "featured_image": {
        "id": 8,
        "name": "northeast.jpg",
        "alternativeText": "Sikkim & Meghalaya (demo image)",
        "caption": null,
        "width": 1600,
        "height": 1000,
        "mime": "image/jpeg",
        "ext": ".jpg",
        "size": 41569,
        "url": "/uploads/dummy/dummy-northeast-f83ac3.jpg",
        "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-northeast-f83ac3.webp",
        "folderId": null,
        "kind": "image",
        "createdAt": "2026-12-12T13:17:32.000Z",
        "updatedAt": "2026-12-12T13:17:32.000Z",
        "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-northeast-f83ac3.jpg",
        "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-northeast-f83ac3.webp",
        "formats": {
          "thumbnail": {
            "url": "/uploads/dummy/formats/thumbnail_dummy-northeast-f83ac3.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-northeast-f83ac3.webp",
            "width": 245,
            "height": 156,
            "size": 2342,
            "mime": "image/webp",
            "label": "Thumbnail"
          },
          "small": {
            "url": "/uploads/dummy/formats/small_dummy-northeast-f83ac3.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-northeast-f83ac3.webp",
            "width": 500,
            "height": 313,
            "size": 4974,
            "mime": "image/webp",
            "label": "Small"
          },
          "medium": {
            "url": "/uploads/dummy/formats/medium_dummy-northeast-f83ac3.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-northeast-f83ac3.webp",
            "width": 750,
            "height": 469,
            "size": 8010,
            "mime": "image/webp",
            "label": "Medium"
          },
          "large": {
            "url": "/uploads/dummy/formats/large_dummy-northeast-f83ac3.webp",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-northeast-f83ac3.webp",
            "width": 1000,
            "height": 625,
            "size": 11046,
            "mime": "image/webp",
            "label": "Large"
          }
        },
        "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-northeast-f83ac3.webp 500w,…",
        "focalPoint": null
      },
      "author": {
        "id": 1
      },
      "tags": [
        "sikkim",
        "north-east",
        "guides"
      ],
      "seo": {
        "meta_title": "Sikkim Permits: A Simple Guide for First-Timers | Trip Quickly",
        "meta_description": "Which places need a permit, and how to get one in Gangtok.",
        "keywords": null,
        "canonical_url": null,
        "og_image": {
          "id": 8,
          "name": "northeast.jpg",
          "alternativeText": "Sikkim & Meghalaya (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 41569,
          "url": "/uploads/dummy/dummy-northeast-f83ac3.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-northeast-f83ac3.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:32.000Z",
          "updatedAt": "2026-12-12T13:17:32.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-northeast-f83ac3.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-northeast-f83ac3.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-northeast-f83ac3.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-northeast-f83ac3.webp",
              "width": 245,
              "height": 156,
              "size": 2342,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-northeast-f83ac3.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-northeast-f83ac3.webp",
              "width": 500,
              "height": 313,
              "size": 4974,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-northeast-f83ac3.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-northeast-f83ac3.webp",
              "width": 750,
              "height": 469,
              "size": 8010,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-northeast-f83ac3.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-northeast-f83ac3.webp",
              "width": 1000,
              "height": 625,
              "size": 11046,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-northeast-f83ac3.webp 500w,…",
          "focalPoint": null
        },
        "no_index": false
      },
      "status": "published",
      "publishedAt": "2026-12-12T13:17:41.000Z",
      "scheduledAt": null,
      "isFeatured": false,
      "createdAt": "2026-12-12T13:17:41.000Z",
      "updatedAt": "2026-12-12T13:17:41.000Z"
    },
    "meta": {}
  },
  "hotels.reviews": {
    "data": [
      {
        "id": 9,
        "name": "Karan Malhotra",
        "rating": 4,
        "ratings": {},
        "title": "Value for money",
        "body": "Good hotels for the price. Breakfast could have more variety, everything else was excellent.",
        "tripType": null,
        "travelDate": "2026-11",
        "verified": true,
        "reply": null,
        "repliedAt": null,
        "createdAt": "2026-12-12T13:17:49.000Z",
        "date": "2026-12-12T13:17:49.000Z"
      }
    ],
    "meta": {
      "summary": {
        "count": 1,
        "average": 4,
        "stars": {
          "1": 0,
          "2": 0,
          "3": 0,
          "4": 1,
          "5": 0
        },
        "parts": []
      },
      "pagination": {
        "page": 1,
        "perPage": 20,
        "total": 1,
        "pageCount": 1
      },
      "rating": {
        "average": 4,
        "count": 1
      }
    }
  },
  "content.find#pages-list": {
    "data": [
      {
        "id": 2,
        "title": "About us",
        "slug": "about-us"
      },
      {
        "id": 15,
        "title": "Calangute Bay Inn",
        "slug": "hotel-detail"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 25,
        "pageCount": 1,
        "total": 19
      }
    }
  },
  "content.single#website-layout": {
    "data": {
      "id": 1,
      "logo": {
        "id": 31,
        "name": "logo.png",
        "alternativeText": null,
        "caption": null,
        "width": 110,
        "height": 109,
        "mime": "image/png",
        "ext": ".png",
        "size": 14825,
        "url": "/uploads/2026/12/website-logo-01213e6e.png",
        "thumbnailUrl": "/uploads/2026/12/formats/thumbnail_website-logo-01213e6e.webp",
        "folderId": 1,
        "kind": "image",
        "createdAt": "2026-12-17T02:54:31.000Z",
        "updatedAt": "2026-12-17T02:54:31.000Z",
        "absoluteUrl": "https://cms.example.com/uploads/2026/12/website-logo-01213e6e.png",
        "absoluteThumbnailUrl": "https://cms.example.com/uploads/2026/12/formats/thumbnail_website-logo-01213e6e.webp",
        "formats": {
          "thumbnail": {
            "url": "/uploads/2026/12/formats/thumbnail_website-logo-01213e6e.webp",
            "absoluteUrl": "https://cms.example.com/uploads/2026/12/formats/thumbnail_website-logo-01213e6e.webp",
            "width": 110,
            "height": 109,
            "size": 3154,
            "mime": "image/webp",
            "label": "Thumbnail"
          }
        },
        "srcset": null,
        "focalPoint": null
      },
      "menu": [
        {
          "label": "Holiday Package",
          "short_label": "Holiday\nPackage",
          "url": "/home",
          "icon": {
            "id": 33,
            "name": "icon-holiday.png",
            "alternativeText": null,
            "caption": null,
            "width": 60,
            "height": 52,
            "mime": "image/png",
            "ext": ".png",
            "size": 2718,
            "url": "/uploads/2026/12/website-icon-holiday-f19c74b0.png",
            "thumbnailUrl": "/uploads/2026/12/formats/thumbnail_website-icon-holiday-f19c74b0.webp",
            "folderId": 1,
            "kind": "image",
            "createdAt": "2026-12-17T02:54:31.000Z",
            "updatedAt": "2026-12-17T02:54:31.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/2026/12/website-icon-holiday-f19c74b0.png",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/2026/12/formats/thumbnail_website-icon-holiday-f19c74b0.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/2026/12/formats/thumbnail_website-icon-holiday-f19c74b0.webp",
                "absoluteUrl": "https://cms.example.com/uploads/2026/12/formats/thumbnail_website-icon-holiday-f19c74b0.webp",
                "width": 60,
                "height": 52,
                "size": 1228,
                "mime": "image/webp",
                "label": "Thumbnail"
              }
            },
            "srcset": null,
            "focalPoint": null
          },
          "icon_dark": {
            "id": 32,
            "name": "icon-holiday-bw.png",
            "alternativeText": null,
            "caption": null,
            "width": 60,
            "height": 52,
            "mime": "image/png",
            "ext": ".png",
            "size": 2625,
            "url": "/uploads/2026/12/website-icon-holiday-bw-adbd3561.png",
            "thumbnailUrl": "/uploads/2026/12/formats/thumbnail_website-icon-holiday-bw-adbd3561.webp",
            "folderId": 1,
            "kind": "image",
            "createdAt": "2026-12-17T02:54:31.000Z",
            "updatedAt": "2026-12-17T02:54:31.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/2026/12/website-icon-holiday-bw-adbd3561.png",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/2026/12/formats/thumbnail_website-icon-holiday-bw-adbd3561.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/2026/12/formats/thumbnail_website-icon-holiday-bw-adbd3561.webp",
                "absoluteUrl": "https://cms.example.com/uploads/2026/12/formats/thumbnail_website-icon-holiday-bw-adbd3561.webp",
                "width": 60,
                "height": 52,
                "size": 1146,
                "mime": "image/webp",
                "label": "Thumbnail"
              }
            },
            "srcset": null,
            "focalPoint": null
          }
        }
      ],
      "phones": "9547142736\n8967401433",
      "social": [
        {
          "network": "facebook",
          "url": "#"
        }
      ],
      "footer_about": "Holiday packages, homestays, villas and hotels - planned by our travel experts for a better trip.",
      "footer_social": [
        {
          "network": "facebook",
          "url": "https://www.facebook.com/tripquickly24/"
        }
      ],
      "footer_links": [
        {
          "label": "Holiday Package",
          "url": "/home"
        }
      ],
      "policy_links": [
        {
          "label": "Payment Security",
          "url": "/payment-security"
        }
      ],
      "footer_phones": "+91 95471 42736\n+91 89674 01433",
      "footer_email": "info@example.com",
      "android_url": "#",
      "apple_url": "#",
      "copyright": "© 2026 Trip Quickly. All rights reserved.",
      "createdAt": "2026-12-17T02:54:31.000Z",
      "updatedAt": "2026-12-17T02:54:31.000Z"
    },
    "meta": {}
  },
  "store.packages.meta#level-1": {
    "data": {
      "type": "group-package",
      "types": [
        "group-package",
        "personal-package"
      ],
      "categories": [
        {
          "id": 1,
          "name": "Adventure",
          "slug": "adventure",
          "parentId": null,
          "level": 1,
          "path": "Adventure",
          "sortOrder": 0,
          "depth": 0,
          "packages": 1
        },
        {
          "id": 10,
          "name": "Pilgrimage",
          "slug": "pilgrimage",
          "parentId": null,
          "level": 1,
          "path": "Pilgrimage",
          "sortOrder": 1,
          "depth": 0,
          "packages": 1
        }
      ],
      "destinations": [
        {
          "id": 1,
          "name": "India",
          "slug": "india",
          "parentId": null,
          "level": "Country",
          "path": "India",
          "region": "National",
          "code": "IN",
          "depth": 0,
          "packages": 5
        },
        {
          "id": 57,
          "name": "Indonesia",
          "slug": "indonesia",
          "parentId": null,
          "level": "Country",
          "path": "Indonesia",
          "region": "International",
          "code": "ID",
          "depth": 0,
          "packages": 0
        }
      ],
      "filters": {
        "price": {
          "min": 18500,
          "max": 45000
        },
        "days": {
          "min": 6,
          "max": 10
        },
        "nights": {
          "min": 5,
          "max": 9
        },
        "hotelRating": [
          "1 Star",
          "2 Star",
          "3 Star",
          "4 Star",
          "5 Star"
        ],
        "trainIncluded": [
          true,
          false
        ],
        "flightIncluded": [
          true,
          false
        ],
        "onSale": 0,
        "sort": [
          "featured",
          "price:asc",
          "price:desc",
          "duration:asc",
          "duration:desc",
          "rating:desc",
          "newest",
          "name:asc"
        ]
      }
    }
  },
  "hotels.meta#hotel-level-1": {
    "data": {
      "currency": "INR",
      "pricesIncludeTax": false,
      "childFreeAge": 5,
      "maxNights": 30,
      "maxRooms": 10,
      "propertyTypes": [
        {
          "key": "hotel",
          "label": "Hotel",
          "plural": "Hotels"
        },
        {
          "key": "homestay-villa",
          "label": "Homestay & Villa",
          "plural": "Homestays & Villas"
        }
      ],
      "categories": [
        {
          "id": 3,
          "name": "Budget",
          "slug": "budget",
          "kind": "class",
          "parentId": null,
          "level": 1,
          "propertyType": "hotel"
        },
        {
          "id": 18,
          "name": "Standard",
          "slug": "standard",
          "kind": "class",
          "parentId": null,
          "level": 1,
          "propertyType": "hotel"
        }
      ],
      "locations": [
        {
          "id": 1,
          "name": "India",
          "slug": "india",
          "kind": "country",
          "parentId": null,
          "level": 1,
          "depth": 0,
          "path": "India",
          "propertyType": "hotel"
        }
      ],
      "amenities": {
        "hotel": {
          "wifi": "Free Wi-Fi",
          "parking": "Free parking",
          "pool": "Swimming pool",
          "restaurant": "Restaurant",
          "bar": "Bar",
          "room_service": "24-hour room service",
          "front_desk_24h": "24-hour front desk",
          "power_backup": "Power backup",
          "lift": "Lift",
          "ac": "Air conditioning",
          "spa": "Spa",
          "gym": "Fitness centre",
          "airport_shuttle": "Airport transfer",
          "laundry": "Laundry",
          "doctor_on_call": "Doctor on call",
          "travel_desk": "Travel desk",
          "kids_play": "Kids play area",
          "banquet": "Banquet hall",
          "conference": "Conference room",
          "garden": "Garden",
          "bonfire": "Bonfire",
          "beach_access": "Beach access",
          "pet_friendly": "Pets allowed",
          "wheelchair": "Wheelchair accessible",
          "ev_charging": "EV charging",
          "cctv": "CCTV",
          "breakfast": "Breakfast available",
          "veg_only": "Pure veg kitchen"
        },
        "room": {
          "ac": "Air conditioning",
          "tv": "TV",
          "wifi": "Wi-Fi",
          "kettle": "Tea / coffee maker",
          "minibar": "Minibar",
          "safe": "In-room safe",
          "heater": "Room heater",
          "geyser": "Hot water",
          "bathtub": "Bathtub",
          "balcony": "Balcony",
          "work_desk": "Work desk",
          "wardrobe": "Wardrobe",
          "toiletries": "Toiletries",
          "hair_dryer": "Hair dryer",
          "iron": "Iron",
          "fridge": "Fridge",
          "sofa": "Sofa",
          "kitchenette": "Kitchenette",
          "private_pool": "Private pool",
          "jacuzzi": "Jacuzzi",
          "sound_proof": "Soundproof"
        }
      },
      "mealPlans": {
        "EP": "Room only (EP)",
        "CP": "Breakfast included (CP)",
        "MAP": "Breakfast + lunch or dinner (MAP)",
        "AP": "All meals (AP)",
        "AI": "All inclusive"
      },
      "roomCategories": {
        "standard": "Standard",
        "deluxe": "Deluxe",
        "super-deluxe": "Super Deluxe",
        "premium": "Premium",
        "executive": "Executive",
        "club": "Club",
        "suite": "Suite",
        "family-room": "Family Room",
        "cottage": "Cottage",
        "villa": "Villa",
        "tent": "Luxury Tent",
        "dormitory": "Dormitory"
      },
      "bedTypes": {
        "king": "King bed",
        "queen": "Queen bed",
        "double": "Double bed",
        "twin": "Twin beds",
        "single": "Single bed",
        "bunk": "Bunk beds",
        "sofa": "Sofa bed"
      },
      "roomViews": {
        "valley": "Valley view",
        "mountain": "Mountain view",
        "sea": "Sea view",
        "lake": "Lake view",
        "river": "River view",
        "garden": "Garden view",
        "pool": "Pool view",
        "city": "City view",
        "forest": "Forest view",
        "courtyard": "Courtyard view",
        "none": "No view"
      },
      "starRatings": [
        1,
        2,
        3,
        4,
        5
      ],
      "coupons": {
        "enabled": true,
        "types": {
          "percent": "Percentage discount",
          "fixed_cart": "Fixed cart discount",
          "fixed_package": "Fixed discount per traveller / guest",
          "fixed_night": "Fixed discount per room-night (hotels)"
        }
      }
    }
  },
  "hotels.meta#homestay-villa-level-1": {
    "data": {
      "currency": "INR",
      "pricesIncludeTax": false,
      "childFreeAge": 5,
      "maxNights": 30,
      "maxRooms": 10,
      "propertyTypes": [
        {
          "key": "hotel",
          "label": "Hotel",
          "plural": "Hotels"
        },
        {
          "key": "homestay-villa",
          "label": "Homestay & Villa",
          "plural": "Homestays & Villas"
        }
      ],
      "categories": [
        {
          "id": 22,
          "name": "Budget",
          "slug": "budget",
          "kind": "class",
          "parentId": null,
          "level": 1,
          "propertyType": "homestay-villa"
        },
        {
          "id": 23,
          "name": "Premium",
          "slug": "premium",
          "kind": "class",
          "parentId": null,
          "level": 1,
          "propertyType": "homestay-villa"
        }
      ],
      "locations": [
        {
          "id": 25,
          "name": "India",
          "slug": "india",
          "kind": "country",
          "parentId": null,
          "level": 1,
          "depth": 0,
          "path": "India",
          "propertyType": "homestay-villa"
        }
      ],
      "amenities": {
        "hotel": {
          "wifi": "Free Wi-Fi",
          "parking": "Free parking",
          "pool": "Swimming pool",
          "restaurant": "Restaurant",
          "bar": "Bar",
          "room_service": "24-hour room service",
          "front_desk_24h": "24-hour front desk",
          "power_backup": "Power backup",
          "lift": "Lift",
          "ac": "Air conditioning",
          "spa": "Spa",
          "gym": "Fitness centre",
          "airport_shuttle": "Airport transfer",
          "laundry": "Laundry",
          "doctor_on_call": "Doctor on call",
          "travel_desk": "Travel desk",
          "kids_play": "Kids play area",
          "banquet": "Banquet hall",
          "conference": "Conference room",
          "garden": "Garden",
          "bonfire": "Bonfire",
          "beach_access": "Beach access",
          "pet_friendly": "Pets allowed",
          "wheelchair": "Wheelchair accessible",
          "ev_charging": "EV charging",
          "cctv": "CCTV",
          "breakfast": "Breakfast available",
          "veg_only": "Pure veg kitchen"
        },
        "room": {
          "ac": "Air conditioning",
          "tv": "TV",
          "wifi": "Wi-Fi",
          "kettle": "Tea / coffee maker",
          "minibar": "Minibar",
          "safe": "In-room safe",
          "heater": "Room heater",
          "geyser": "Hot water",
          "bathtub": "Bathtub",
          "balcony": "Balcony",
          "work_desk": "Work desk",
          "wardrobe": "Wardrobe",
          "toiletries": "Toiletries",
          "hair_dryer": "Hair dryer",
          "iron": "Iron",
          "fridge": "Fridge",
          "sofa": "Sofa",
          "kitchenette": "Kitchenette",
          "private_pool": "Private pool",
          "jacuzzi": "Jacuzzi",
          "sound_proof": "Soundproof"
        }
      },
      "mealPlans": {
        "EP": "Room only (EP)",
        "CP": "Breakfast included (CP)",
        "MAP": "Breakfast + lunch or dinner (MAP)",
        "AP": "All meals (AP)",
        "AI": "All inclusive"
      },
      "roomCategories": {
        "standard": "Standard",
        "deluxe": "Deluxe",
        "super-deluxe": "Super Deluxe",
        "premium": "Premium",
        "executive": "Executive",
        "club": "Club",
        "suite": "Suite",
        "family-room": "Family Room",
        "cottage": "Cottage",
        "villa": "Villa",
        "tent": "Luxury Tent",
        "dormitory": "Dormitory"
      },
      "bedTypes": {
        "king": "King bed",
        "queen": "Queen bed",
        "double": "Double bed",
        "twin": "Twin beds",
        "single": "Single bed",
        "bunk": "Bunk beds",
        "sofa": "Sofa bed"
      },
      "roomViews": {
        "valley": "Valley view",
        "mountain": "Mountain view",
        "sea": "Sea view",
        "lake": "Lake view",
        "river": "River view",
        "garden": "Garden view",
        "pool": "Pool view",
        "city": "City view",
        "forest": "Forest view",
        "courtyard": "Courtyard view",
        "none": "No view"
      },
      "starRatings": [
        1,
        2,
        3,
        4,
        5
      ],
      "coupons": {
        "enabled": true,
        "types": {
          "percent": "Percentage discount",
          "fixed_cart": "Fixed cart discount",
          "fixed_package": "Fixed discount per traveller / guest",
          "fixed_night": "Fixed discount per room-night (hotels)"
        }
      }
    }
  },
  "content.find#destinations-level-1": {
    "data": [
      {
        "id": 1,
        "name": "India",
        "slug": "india",
        "level": "Country",
        "parent": null,
        "code": "IN",
        "region": "National",
        "full_path": "India",
        "short_description": "Mountains, beaches, deserts and backwaters — one country, every kind of holiday.",
        "description": "<p>Mountains, beaches, deserts and backwaters — one country, every kind of holiday.</p>",
        "image": {
          "id": 3,
          "name": "india.jpg",
          "alternativeText": "Incredible India (demo image)",
          "caption": null,
          "width": 1600,
          "height": 1000,
          "mime": "image/jpeg",
          "ext": ".jpg",
          "size": 28405,
          "url": "/uploads/dummy/dummy-india-fc847b.jpg",
          "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-india-fc847b.webp",
          "folderId": null,
          "kind": "image",
          "createdAt": "2026-12-12T13:17:31.000Z",
          "updatedAt": "2026-12-12T13:17:31.000Z",
          "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-india-fc847b.jpg",
          "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-india-fc847b.webp",
          "formats": {
            "thumbnail": {
              "url": "/uploads/dummy/formats/thumbnail_dummy-india-fc847b.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-india-fc847b.webp",
              "width": 245,
              "height": 156,
              "size": 1398,
              "mime": "image/webp",
              "label": "Thumbnail"
            },
            "small": {
              "url": "/uploads/dummy/formats/small_dummy-india-fc847b.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-india-fc847b.webp",
              "width": 500,
              "height": 313,
              "size": 2884,
              "mime": "image/webp",
              "label": "Small"
            },
            "medium": {
              "url": "/uploads/dummy/formats/medium_dummy-india-fc847b.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-india-fc847b.webp",
              "width": 750,
              "height": 469,
              "size": 4870,
              "mime": "image/webp",
              "label": "Medium"
            },
            "large": {
              "url": "/uploads/dummy/formats/large_dummy-india-fc847b.webp",
              "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-india-fc847b.webp",
              "width": 1000,
              "height": 625,
              "size": 6910,
              "mime": "image/webp",
              "label": "Large"
            }
          },
          "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-india-fc847b.webp 500w, https://cms.example.com/uploads/dummy/formats/medium_dummy-india-fc847b.webp 750w, https://cms.example.com/uploads/dummy/formats/large_dummy-india-fc847b.webp 1000w, https://cms.example.com/uploads/dummy/dummy-india-fc847b.jpg 1600w",
          "focalPoint": null
        },
        "gallery": [
          {
            "id": 3,
            "name": "india.jpg",
            "alternativeText": "Incredible India (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 28405,
            "url": "/uploads/dummy/dummy-india-fc847b.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-india-fc847b.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:31.000Z",
            "updatedAt": "2026-12-12T13:17:31.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-india-fc847b.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-india-fc847b.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-india-fc847b.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-india-fc847b.webp",
                "width": 245,
                "height": 156,
                "size": 1398,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-india-fc847b.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-india-fc847b.webp",
                "width": 500,
                "height": 313,
                "size": 2884,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-india-fc847b.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-india-fc847b.webp",
                "width": 750,
                "height": 469,
                "size": 4870,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-india-fc847b.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-india-fc847b.webp",
                "width": 1000,
                "height": 625,
                "size": 6910,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-india-fc847b.webp 500w, https://cms.example.com/uploads/dummy/formats/medium_dummy-india-fc847b.webp 750w, https://cms.example.com/uploads/dummy/formats/large_dummy-india-fc847b.webp 1000w, https://cms.example.com/uploads/dummy/dummy-india-fc847b.jpg 1600w",
            "focalPoint": null
          }
        ],
        "seo": {
          "meta_title": "India | Trip Quickly",
          "meta_description": "Mountains, beaches, deserts and backwaters — one country, every kind of holiday.",
          "keywords": null,
          "canonical_url": null,
          "og_image": {
            "id": 3,
            "name": "india.jpg",
            "alternativeText": "Incredible India (demo image)",
            "caption": null,
            "width": 1600,
            "height": 1000,
            "mime": "image/jpeg",
            "ext": ".jpg",
            "size": 28405,
            "url": "/uploads/dummy/dummy-india-fc847b.jpg",
            "thumbnailUrl": "/uploads/dummy/formats/thumbnail_dummy-india-fc847b.webp",
            "folderId": null,
            "kind": "image",
            "createdAt": "2026-12-12T13:17:31.000Z",
            "updatedAt": "2026-12-12T13:17:31.000Z",
            "absoluteUrl": "https://cms.example.com/uploads/dummy/dummy-india-fc847b.jpg",
            "absoluteThumbnailUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-india-fc847b.webp",
            "formats": {
              "thumbnail": {
                "url": "/uploads/dummy/formats/thumbnail_dummy-india-fc847b.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/thumbnail_dummy-india-fc847b.webp",
                "width": 245,
                "height": 156,
                "size": 1398,
                "mime": "image/webp",
                "label": "Thumbnail"
              },
              "small": {
                "url": "/uploads/dummy/formats/small_dummy-india-fc847b.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/small_dummy-india-fc847b.webp",
                "width": 500,
                "height": 313,
                "size": 2884,
                "mime": "image/webp",
                "label": "Small"
              },
              "medium": {
                "url": "/uploads/dummy/formats/medium_dummy-india-fc847b.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/medium_dummy-india-fc847b.webp",
                "width": 750,
                "height": 469,
                "size": 4870,
                "mime": "image/webp",
                "label": "Medium"
              },
              "large": {
                "url": "/uploads/dummy/formats/large_dummy-india-fc847b.webp",
                "absoluteUrl": "https://cms.example.com/uploads/dummy/formats/large_dummy-india-fc847b.webp",
                "width": 1000,
                "height": 625,
                "size": 6910,
                "mime": "image/webp",
                "label": "Large"
              }
            },
            "srcset": "https://cms.example.com/uploads/dummy/formats/small_dummy-india-fc847b.webp 500w, https://cms.example.com/uploads/dummy/formats/medium_dummy-india-fc847b.webp 750w, https://cms.example.com/uploads/dummy/formats/large_dummy-india-fc847b.webp 1000w, https://cms.example.com/uploads/dummy/dummy-india-fc847b.jpg 1600w",
            "focalPoint": null
          },
          "no_index": false
        },
        "status": "published",
        "publishedAt": "2026-12-12T13:17:37.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:37.000Z",
        "updatedAt": "2026-12-12T13:17:37.000Z"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 25,
        "pageCount": 1,
        "total": 5
      }
    }
  },
  "content.find#hotel-locations-level-1": {
    "data": [
      {
        "id": 1,
        "name": "India",
        "slug": "india",
        "kind": "Country",
        "parent": null,
        "level": 1,
        "full_path": "India",
        "destination": {
          "id": 1
        },
        "sort_order": 0,
        "short_description": "Hotels in India.",
        "description": null,
        "image": null,
        "seo": null,
        "status": "published",
        "publishedAt": "2026-12-12T13:17:40.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:40.000Z",
        "updatedAt": "2026-12-12T13:17:40.000Z"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 25,
        "pageCount": 1,
        "total": 1
      }
    }
  },
  "content.find#homestay-locations-level-1": {
    "data": [
      {
        "id": 1,
        "name": "India",
        "slug": "india",
        "kind": "Country",
        "parent": null,
        "level": 1,
        "full_path": "India",
        "destination": null,
        "sort_order": 0,
        "short_description": "Homestays & villas in India.",
        "description": null,
        "image": null,
        "seo": null,
        "status": "published",
        "publishedAt": "2026-12-12T13:17:43.000Z",
        "scheduledAt": null,
        "isFeatured": false,
        "createdAt": "2026-12-12T13:17:43.000Z",
        "updatedAt": "2026-12-12T13:17:43.000Z"
      }
    ],
    "meta": {
      "pagination": {
        "page": 1,
        "pageSize": 25,
        "pageCount": 1,
        "total": 1
      }
    }
  }
};

export default EXAMPLES;
