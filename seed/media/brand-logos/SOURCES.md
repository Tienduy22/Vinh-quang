# Vehicle brand artwork

Consumer: `src/site/compositions/HomePage.astro`, featured vehicle brand carousel.
These are local identity assets, not generated or font-based approximations. CMS `featured_brands` still owns membership, order, accessible names and destinations.

- Honda, Mazda, Ford, Hyundai, Kia: https://github.com/filippofilip95/car-logos-dataset/tree/v2.8.0/logos/thumb
- Toyota: https://www.carlogos.org/car-logos/toyota-logo-2005.png
- Mitsubishi: https://www.carlogos.org/car-logos/mitsubishi-logo-1985.png

Retrieved 2026-12-02. The Toyota asset contains only the emblem, so its CMS name is rendered below it. Other files contain their brand wordmarks. Assets retain their original aspect ratio and colors. Logos and trademarks remain the property of their respective owners; the dataset license does not transfer trademark rights.

## 2026-12-04 bổ sung
- Nissan, Suzuki, Isuzu: fallback lấy trực tiếp từ sprite gốc `public/footer-icons/auto-brands.png` của dự án. Các ảnh fallback có kích thước rất nhỏ; không phải logo độ phân giải cao.
- Các file PNG gốc được giữ nguyên byte và nhập vào EmDash Media thông qua `$media.file` trong seed; không dùng làm fallback runtime.
