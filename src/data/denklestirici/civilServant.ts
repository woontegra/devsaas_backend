/**
 * Denkleştirici adalet veri tablosu — SADECE SUNUCUDA KULLANILIR.
 * Bu dosya frontend veya masaüstü programa kopyalanmamalıdır.
 */
/** En düşük memur maaşı. seri A = aile yardımı dahil (eş + 2 çocuk), B = aile yardımı hariç. ay = geçerlilik başlangıç ayı. */
export interface CivilServantRow { seri: "A" | "B"; ay: string; tutar: number; durum: string; kaynak: string }
export const DK_CIVIL_SERVANT: CivilServantRow[] = [
 {
  "seri": "B",
  "ay": "1997-07",
  "tutar": 36.731,
  "durum": "Gerçekleşen",
  "kaynak": "Hürriyet 18.10.1997 – En düşük memur maaşı 48 milyon"
 },
 {
  "seri": "A",
  "ay": "1998-01",
  "tutar": 52.292,
  "durum": "Tahmin (bütçe)",
  "kaynak": "Hürriyet 18.10.1997 – En düşük memur maaşı 48 milyon"
 },
 {
  "seri": "B",
  "ay": "1998-01",
  "tutar": 48.218,
  "durum": "Tahmin (bütçe)",
  "kaynak": "Hürriyet 18.10.1997 – En düşük memur maaşı 48 milyon"
 },
 {
  "seri": "B",
  "ay": "1998-01",
  "tutar": 49.08,
  "durum": "Gerçekleşen",
  "kaynak": "Hürriyet 11.06.1998 – En düşük memur maaşı 59 milyon liraya çıkıyor"
 },
 {
  "seri": "B",
  "ay": "1998-07",
  "tutar": 58.896,
  "durum": "Tahmin (%20 zam)",
  "kaynak": "Hürriyet 11.06.1998 – En düşük memur maaşı 59 milyon liraya çıkıyor"
 },
 {
  "seri": "B",
  "ay": "1998-10",
  "tutar": 66.261,
  "durum": "Gerçekleşen",
  "kaynak": "Hürriyet 18.10.1998 – En düşük memur maaşı 85.2 milyona çıkıyor"
 },
 {
  "seri": "B",
  "ay": "1999-01",
  "tutar": 87.448,
  "durum": "Gerçekleşen",
  "kaynak": "Hürriyet 31.12.1998 – En düşük memur maaşı 87.4 milyon liraya çıktı"
 },
 {
  "seri": "B",
  "ay": "1999-07",
  "tutar": 105.256,
  "durum": "Gerçekleşen",
  "kaynak": "Hürriyet 10.07.1999 – En düşük memur maaşı 105 milyon liraya çıktı"
 },
 {
  "seri": "B",
  "ay": "2000-01",
  "tutar": 128.02,
  "durum": "Gerçekleşen",
  "kaynak": "Hürriyet 13.07.2000 – En düşük memur maaşı 141 milyon lirayı aştı"
 },
 {
  "seri": "B",
  "ay": "2000-07",
  "tutar": 141.08,
  "durum": "Gerçekleşen",
  "kaynak": "Hürriyet 13.07.2000 – En düşük memur maaşı 141 milyon lirayı aştı"
 },
 {
  "seri": "B",
  "ay": "2000-12",
  "tutar": 148.4,
  "durum": "Gerçekleşen",
  "kaynak": "Bigpara 03.01.2001 – En düşük memur aylığı 163 milyon lira oluyor"
 },
 {
  "seri": "B",
  "ay": "2001-01",
  "tutar": 163.3,
  "durum": "Gerçekleşen",
  "kaynak": "Bigpara 03.01.2001 – En düşük memur aylığı 163 milyon lira oluyor"
 },
 {
  "seri": "B",
  "ay": "2001-05",
  "tutar": 193.88,
  "durum": "Gerçekleşen (Temmuz öncesi mevcut)",
  "kaynak": "Milliyet – Memura sadece yüzde 5"
 },
 {
  "seri": "B",
  "ay": "2001-07",
  "tutar": 203.574,
  "durum": "Tahmin",
  "kaynak": "Milliyet – Memura sadece yüzde 5"
 },
 {
  "seri": "B",
  "ay": "2001-07",
  "tutar": 210.93,
  "durum": "Gerçekleşen (Ekim öncesi mevcut)",
  "kaynak": "Bigpara 10.10.2001 – En düşük memur maaşı 223 milyon lira"
 },
 {
  "seri": "B",
  "ay": "2001-10",
  "tutar": 223.2,
  "durum": "Gerçekleşen",
  "kaynak": "Bigpara 10.10.2001 – En düşük memur maaşı 223 milyon lira"
 },
 {
  "seri": "B",
  "ay": "2002-01",
  "tutar": 245.68,
  "durum": "Tahmin",
  "kaynak": "Hürriyet – Zamlı memur maaşları"
 },
 {
  "seri": "B",
  "ay": "2002-07",
  "tutar": 293.23,
  "durum": "Gerçekleşen",
  "kaynak": "Hürriyet 12.07.2002 – Mini zamla en düşük memur maaşı 293 milyona çıktı"
 },
 {
  "seri": "B",
  "ay": "2002-10",
  "tutar": 365.0,
  "durum": "Gerçekleşen (yaklaşık)",
  "kaynak": "Hürriyet – En düşük memur maaşı net 365 milyon oldu"
 },
 {
  "seri": "A",
  "ay": "2002-12",
  "tutar": 373.0,
  "durum": "Gerçekleşen",
  "kaynak": "Hürriyet 26.12.2002 – En düşük memur maaşı 424 milyon lira oluyor"
 },
 {
  "seri": "A",
  "ay": "2002-12",
  "tutar": 392.0,
  "durum": "Gerçekleşen",
  "kaynak": "SBB verisi (Habertürk haberi)"
 },
 {
  "seri": "A",
  "ay": "2003-01",
  "tutar": 424.3,
  "durum": "Gerçekleşen",
  "kaynak": "Hürriyet 26.12.2002 – En düşük memur maaşı 424 milyon lira oluyor"
 },
 {
  "seri": "A",
  "ay": "2003-07",
  "tutar": 488.13,
  "durum": "Gerçekleşen",
  "kaynak": "Bigpara 15.10.2003 – En düşük memur maaşı 517.5 milyon"
 },
 {
  "seri": "A",
  "ay": "2004-01",
  "tutar": 517.418,
  "durum": "Tahmin",
  "kaynak": "Bigpara 15.10.2003 – En düşük memur maaşı 517.5 milyon"
 },
 {
  "seri": "A",
  "ay": "2004-07",
  "tutar": 544.0,
  "durum": "Gerçekleşen",
  "kaynak": "Habertürk – Memur maaşının son 15 yılı"
 },
 {
  "seri": "B",
  "ay": "2005-01",
  "tutar": 509.49,
  "durum": "Gerçekleşen",
  "kaynak": "Türk-İş görüşü (Maliye verisi)"
 },
 {
  "seri": "B",
  "ay": "2005-07",
  "tutar": 541.0,
  "durum": "Gerçekleşen",
  "kaynak": "Memurlar.net – 2006 yılı memur ve emekli maaşları"
 },
 {
  "seri": "B",
  "ay": "2006-01",
  "tutar": 595.0,
  "durum": "Gerçekleşen",
  "kaynak": "Memurlar.net – 2006 yılı memur ve emekli maaşları"
 },
 {
  "seri": "B",
  "ay": "2006-07",
  "tutar": 650.0,
  "durum": "Tahmin",
  "kaynak": "Memurlar.net – 2006 yılı memur ve emekli maaşları"
 },
 {
  "seri": "A",
  "ay": "2006-11",
  "tutar": 765.0,
  "durum": "Gerçekleşen",
  "kaynak": "TBMM tutanağı (Maliye Bakanı Unakıtan) / ÇSGB geçmiş verileri"
 },
 {
  "seri": "B",
  "ay": "2007-01",
  "tutar": 781.0,
  "durum": "Kontrol edilmeli",
  "kaynak": "Habertürk / Memurlar.net – Memur maaşının son 15 yılı"
 },
 {
  "seri": "A",
  "ay": "2007-07",
  "tutar": 843.0,
  "durum": "Gerçekleşen",
  "kaynak": "Memurlar.net / Bigpara – Başbakan Erdoğan açıklaması"
 },
 {
  "seri": "A",
  "ay": "2008-01",
  "tutar": 887.0,
  "durum": "Tahmin (bütçe)",
  "kaynak": "Hürriyet – En düşük memur maaşı 776 YTL oluyor (Unakıtan, aile yardımı dahil)"
 },
 {
  "seri": "B",
  "ay": "2008-07",
  "tutar": 812.0,
  "durum": "Gerçekleşen",
  "kaynak": "Habertürk – Memur maaşının son 15 yılı"
 },
 {
  "seri": "A",
  "ay": "2008-08",
  "tutar": 1119.0,
  "durum": "Gerçekleşen",
  "kaynak": "Memurlar.net – Memur maaşı zam oranları açıklandı (Erdoğan)"
 },
 {
  "seri": "A",
  "ay": "2009-07",
  "tutar": 1218.0,
  "durum": "Gerçekleşen",
  "kaynak": "NTV – En düşük memur maaşı 1254 lira"
 },
 {
  "seri": "B",
  "ay": "2009-07",
  "tutar": 1018.82,
  "durum": "Kontrol edilmeli",
  "kaynak": "Katipler.net / Hürriyet – Yeni memur maaşları 2009-2010"
 },
 {
  "seri": "A",
  "ay": "2010-01",
  "tutar": 1254.0,
  "durum": "Gerçekleşen",
  "kaynak": "NTV – En düşük memur maaşı 1254 lira"
 },
 {
  "seri": "B",
  "ay": "2010-01",
  "tutar": 1044.29,
  "durum": "Tahmin",
  "kaynak": "Hürriyet – En düşük memur maaşı 1044,29 TL olacak"
 },
 {
  "seri": "A",
  "ay": "2010-07",
  "tutar": 1300.0,
  "durum": "Gerçekleşen",
  "kaynak": "sol.org.tr – Maliye Bakanı Şimşek (2010 Aralık, aile yardımı dahil)"
 },
 {
  "seri": "B",
  "ay": "2010-07",
  "tutar": 1070.4,
  "durum": "Tahmin",
  "kaynak": "Katipler.net – Yeni memur maaşları 2009-2010"
 },
 {
  "seri": "A",
  "ay": "2011-01",
  "tutar": 1500.0,
  "durum": "Gerçekleşen",
  "kaynak": "Sabah – En düşük memur maaşı 1500 TL"
 },
 {
  "seri": "A",
  "ay": "2011-07",
  "tutar": 1448.0,
  "durum": "Gerçekleşen",
  "kaynak": "Memurlar.net – 9 yılda kimin ücreti ne kadar değer kazandı"
 },
 {
  "seri": "A",
  "ay": "2011-07",
  "tutar": 1538.0,
  "durum": "Gerçekleşen",
  "kaynak": "Memurlar.net / Yeni Akit – Memur maaşının son 15 yılı"
 },
 {
  "seri": "B",
  "ay": "2011-07",
  "tutar": 1408.0,
  "durum": "Gerçekleşen",
  "kaynak": "vergi.tc – ÇSGB yetkilileri (2012)"
 },
 {
  "seri": "A",
  "ay": "2012-01",
  "tutar": 1633.0,
  "durum": "Gerçekleşen",
  "kaynak": "vergi.tc – ÇSGB yetkilileri (2012)"
 },
 {
  "seri": "B",
  "ay": "2012-01",
  "tutar": 1463.0,
  "durum": "Gerçekleşen",
  "kaynak": "vergi.tc – ÇSGB yetkilileri (2012)"
 },
 {
  "seri": "A",
  "ay": "2012-07",
  "tutar": 1762.0,
  "durum": "Gerçekleşen",
  "kaynak": "Milliyet / Hürriyet – Bu rakam 2013 memur zammını belirleyecek"
 },
 {
  "seri": "B",
  "ay": "2012-07",
  "tutar": 1520.0,
  "durum": "Gerçekleşen",
  "kaynak": "Memurlar.net – ÇSGB verileri (Temmuz'da en düşük memur maaşı 1.520 lira)"
 },
 {
  "seri": "A",
  "ay": "2013-01",
  "tutar": 1785.0,
  "durum": "Gerçekleşen",
  "kaynak": "trsorgulama.com – 2013 Memur Maaşları"
 },
 {
  "seri": "B",
  "ay": "2013-01",
  "tutar": 1586.0,
  "durum": "Gerçekleşen",
  "kaynak": "trsorgulama.com / Akçaabat'ın Sesi – 2013 zamlı maaşlar"
 },
 {
  "seri": "A",
  "ay": "2013-07",
  "tutar": 1904.0,
  "durum": "Kontrol edilmeli",
  "kaynak": "Memurlar.net / Habertürk – Memur maaşının son 15 yılı"
 },
 {
  "seri": "B",
  "ay": "2014-01",
  "tutar": 1782.0,
  "durum": "Hesaplanmış (kontrol edilmeli)",
  "kaynak": "Memurunyeri.com – 2014 yılı için ne kadar zam yapıldığı hesaplanamıyor mu?"
 },
 {
  "seri": "A",
  "ay": "2014-07",
  "tutar": 2045.0,
  "durum": "Gerçekleşen",
  "kaynak": "Türkiye Gazetesi – En düşük memur maaşı 2114 lira"
 },
 {
  "seri": "A",
  "ay": "2015-01",
  "tutar": 2114.0,
  "durum": "Gerçekleşen",
  "kaynak": "Memurlar.net – Memurların zamlı maaşı belli oldu (Maliye)"
 },
 {
  "seri": "B",
  "ay": "2015-07",
  "tutar": 1906.0,
  "durum": "Gerçekleşen",
  "kaynak": "Dini Haberler – Memur-Sen verileri"
 },
 {
  "seri": "B",
  "ay": "2016-01",
  "tutar": 2038.54,
  "durum": "Gerçekleşen",
  "kaynak": "Dini Haberler – Memur-Sen verileri"
 },
 {
  "seri": "A",
  "ay": "2016-07",
  "tutar": 2517.0,
  "durum": "Gerçekleşen",
  "kaynak": "Ajans Kamu / Memurlar.net – Zamlı memur maaşları Ocak 2017"
 },
 {
  "seri": "B",
  "ay": "2016-07",
  "tutar": 2140.46,
  "durum": "Tahmin",
  "kaynak": "Dini Haberler – Memur-Sen verileri"
 },
 {
  "seri": "A",
  "ay": "2017-01",
  "tutar": 2601.0,
  "durum": "Gerçekleşen",
  "kaynak": "Altınöz – Memurların zamlı maaşları belli oldu (Maliye)"
 },
 {
  "seri": "A",
  "ay": "2017-01",
  "tutar": 2558.0,
  "durum": "Gerçekleşen",
  "kaynak": "AA / Vergi Dosyası – Maliye Bakanlığı Temmuz 2017 açıklaması"
 },
 {
  "seri": "A",
  "ay": "2017-07",
  "tutar": 2721.0,
  "durum": "Gerçekleşen",
  "kaynak": "Dünya – En düşük memur maaşı 2893 TL oldu (Maliye)"
 },
 {
  "seri": "B",
  "ay": "2017-07",
  "tutar": 2410.0,
  "durum": "Gerçekleşen",
  "kaynak": "Ulaştırma Memur-Sen – Yüzde 17.54 Zam, 258 Maddelik Kazanım Sağladık"
 },
 {
  "seri": "A",
  "ay": "2018-01",
  "tutar": 2893.0,
  "durum": "Gerçekleşen",
  "kaynak": "Dünya / Hürriyet (Noyan Doğan) – Maliye rakamı"
 },
 {
  "seri": "A",
  "ay": "2018-07",
  "tutar": 3133.0,
  "durum": "Gerçekleşen",
  "kaynak": "TRT Haber / Sabah – Maliye Bakanlığı açıklaması"
 },
 {
  "seri": "A",
  "ay": "2019-01",
  "tutar": 3512.0,
  "durum": "Gerçekleşen",
  "kaynak": "Sözcü – Hazine ve Maliye Bakanlığı açıklaması"
 },
 {
  "seri": "A",
  "ay": "2019-07",
  "tutar": 3747.0,
  "durum": "Gerçekleşen",
  "kaynak": "AA – Memurun zamlı maaşı belli oldu (04.01.2020)"
 },
 {
  "seri": "A",
  "ay": "2020-01",
  "tutar": 4000.0,
  "durum": "Gerçekleşen",
  "kaynak": "AA – Memurun zamlı maaşı belli oldu (04.01.2020)"
 },
 {
  "seri": "B",
  "ay": "2020-01",
  "tutar": 3517.0,
  "durum": "Kontrol edilmeli",
  "kaynak": "Timeturk – En düşük memur maaşı ne kadar olacak?"
 },
 {
  "seri": "A",
  "ay": "2020-07",
  "tutar": 4230.0,
  "durum": "Gerçekleşen",
  "kaynak": "Sabah / Milliyet – eşi çalışmayan, 2 çocuklu en düşük memur maaşı"
 },
 {
  "seri": "B",
  "ay": "2020-07",
  "tutar": 3677.0,
  "durum": "Tahmin",
  "kaynak": "Timeturk – En düşük memur maaşı ne kadar olacak?"
 },
 {
  "seri": "A",
  "ay": "2021-01",
  "tutar": 4500.0,
  "durum": "Gerçekleşen",
  "kaynak": "AA – En düşük memur maaşı 4 bin 500 lira oldu"
 },
 {
  "seri": "A",
  "ay": "2021-07",
  "tutar": 4881.0,
  "durum": "Gerçekleşen",
  "kaynak": "Memurlar.net – En düşük memur maaşı 6429 lira oldu"
 },
 {
  "seri": "A",
  "ay": "2022-01",
  "tutar": 6429.0,
  "durum": "Gerçekleşen",
  "kaynak": "Memurlar.net – En düşük memur maaşı 6429 lira oldu"
 },
 {
  "seri": "B",
  "ay": "2022-01",
  "tutar": 5228.0,
  "durum": "Gerçekleşen",
  "kaynak": "Mardinlife – 2022 Hizmetli (15/1) maaşı"
 },
 {
  "seri": "A",
  "ay": "2022-07",
  "tutar": 9105.0,
  "durum": "Gerçekleşen",
  "kaynak": "TRT Haber / Bloomberg HT – Hazine ve Maliye Bakanlığı"
 },
 {
  "seri": "A",
  "ay": "2023-01",
  "tutar": 11836.0,
  "durum": "Gerçekleşen",
  "kaynak": "Hürriyet – Memur maaşları haberleri"
 },
 {
  "seri": "A",
  "ay": "2023-01",
  "tutar": 11848.0,
  "durum": "Gerçekleşen",
  "kaynak": "Sabah – Hazine ve Maliye Bakanlığı açıklaması"
 },
 {
  "seri": "A",
  "ay": "2023-07",
  "tutar": 22017.0,
  "durum": "Gerçekleşen",
  "kaynak": "Hürriyet – En düşük memur maaşını 22 bin 17 TL'ye yükselten teklif"
 },
 {
  "seri": "A",
  "ay": "2024-01",
  "tutar": 32861.0,
  "durum": "Gerçekleşen",
  "kaynak": "Gazete Oksijen – aile yardımı ödeneği dahil"
 },
 {
  "seri": "A",
  "ay": "2024-07",
  "tutar": 39177.0,
  "durum": "Gerçekleşen",
  "kaynak": "Gazete Oksijen / Habertürk"
 },
 {
  "seri": "A",
  "ay": "2025-01",
  "tutar": 43726.0,
  "durum": "Gerçekleşen (kontrol edilmeli)",
  "kaynak": "Cumhuriyet – SBB seçilmiş ücret ve aylıklar tablosu (Ocak 2025)"
 },
 {
  "seri": "B",
  "ay": "2025-01",
  "tutar": 41120.0,
  "durum": "Gerçekleşen",
  "kaynak": "Memurlar.net – En düşük memur maaşı ne kadar oldu"
 },
 {
  "seri": "A",
  "ay": "2025-07",
  "tutar": 50503.0,
  "durum": "Kontrol edilmeli",
  "kaynak": "Kayseri Haber – ÇSGB verisi"
 },
 {
  "seri": "B",
  "ay": "2025-07",
  "tutar": 47522.38,
  "durum": "Gerçekleşen",
  "kaynak": "Memurlar.net – En düşük memur maaşı ne kadar oldu"
 },
 {
  "seri": "A",
  "ay": "2026-01",
  "tutar": 61890.1,
  "durum": "Gerçekleşen",
  "kaynak": "Kayseri Haber (SBB verisi)"
 },
 {
  "seri": "B",
  "ay": "2026-01",
  "tutar": 58305.0,
  "durum": "Gerçekleşen",
  "kaynak": "MEB Personel – Memur-Sen verilerine göre Temmuz 2026 maaş tablosu"
 },
 {
  "seri": "A",
  "ay": "2026-07",
  "tutar": 70224.0,
  "durum": "Gerçekleşen",
  "kaynak": "Erdem Varol – Memur Maaşları 2026"
 },
 {
  "seri": "B",
  "ay": "2026-07",
  "tutar": 66188.0,
  "durum": "Gerçekleşen",
  "kaynak": "MEB Personel – Memur-Sen verilerine göre Temmuz 2026 maaş tablosu"
 }
];
