# Saint portraits for profile pictures

Goal: 30 square head-and-shoulders crops of saints, each with a visible halo,
from public-domain works of Christian art (artist died before 1926, or the
work is medieval or older). Never Jesus Christ, and no crop where Christ's
face appears. Spread across periods: early church and Byzantine, insular and
illuminated manuscripts, medieval Italian and Russian icons, Renaissance,
early modern, and Pre-Raphaelite and Arts and Crafts.

Source: Wikimedia Commons only (files marked public domain). Use the Commons
API to find each file (action=query&list=search&srnamespace=6), check the
licence field says public domain, and record the file page URL.

For each saint:
- crop a square around the head and the whole halo, with a little space;
- save 384x384 JPEG (quality 85) as saints/<id>.jpg, id = short lowercase
  slug, e.g. "andrew-ravenna";
- add an entry to saints/saints.json:
  {"id","name","work","artist","date","source"}
  e.g. {"id":"paul-rublev","name":"St Paul","work":"Zvenigorod Deesis",
  "artist":"Andrei Rublev","date":"c. 1410","source":"https://commons.wikimedia.org/wiki/File:..."}

Candidates (pick 30 with clear halos; replace any that fail):

Early church and Byzantine
- St Peter, Sinai encaustic icon, 6th c. (Saint Catherine's Monastery)
- St Apollinaris, apse mosaic, Sant'Apollinare in Classe, Ravenna, 6th c.
- St Ambrose, mosaic, Sant'Ambrogio, Milan, 5th c.
- Sts Sergius and Bacchus, Sinai icon, 7th c. (crop one)
- St Demetrius, mosaic, Hagios Demetrios, Thessaloniki, 7th c.
- St John Chrysostom, mosaic, Hagia Sophia, Istanbul
- St Nicholas, icon by Aleksa Petrov, Novgorod, 1294
- St George, Novgorod icon, 14th c.
- St Paul, Zvenigorod Deesis, Andrei Rublev, c. 1410
- Archangel Michael, Zvenigorod Deesis, Andrei Rublev

Illuminated manuscripts
- St John, Book of Kells
- St Matthew, Lindisfarne Gospels
- St Mark, Ebbo Gospels
- St Luke, Book of Kells or St Augustine Gospels
- St Gregory the Great, Registrum Gregorii master
- St Cuthbert, Bede's Life of Cuthbert (Yates Thompson 26)

Medieval and early Renaissance Italy
- St Francis, Cimabue, Lower Church of Assisi
- St Clare, Simone Martini, Assisi
- St Louis of Toulouse, Simone Martini
- St Agnes, Duccio, Maestà
- St Catherine of Alexandria, Duccio or Pietro Lorenzetti
- St Dominic, Fra Angelico, San Marco
- St Lawrence, Fra Angelico, Niccoline Chapel
- St Michael, Carlo Crivelli (raised gilt halo)
- St Euphemia, Andrea Mantegna, 1454

Renaissance and early modern
- St Catherine of Alexandria, Raphael, National Gallery
- St Sebastian, Perugino (thin halo)
- St Anne or St Joachim, Giotto, Scrovegni Chapel
- St Barbara or St Catherine, Hans Memling
- The Virgin Mary, Sassoferrato or Fra Angelico Annunciation (Mary only)

Pre-Raphaelite and Arts and Crafts
- The Virgin Mary, Dante Gabriel Rossetti, Ecce Ancilla Domini! (1850)
- St Elizabeth of Hungary, Marianne Stokes (1895)
- St Cecilia or St Dorothy, Edward Burne-Jones (stained-glass designs)
- St George, Edward Burne-Jones
- St Margaret, Phoebe Anna Traquair (only if PD where hosted)
