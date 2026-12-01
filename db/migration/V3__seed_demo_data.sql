-- V3: demo data for the pilot (one college with 2 licences, 2 students, 2 tools)
INSERT INTO colleges (code, name, license_capacity) VALUES ('RP-KIGALI', 'RP Kigali College (pilot)', 2);

INSERT INTO students (college_id, reg_number, full_name, email, is_verified)
SELECT id, '26RP00001', 'Demo Verified Student', 'verified@rp.ac.rw', TRUE FROM colleges WHERE code = 'RP-KIGALI';
INSERT INTO students (college_id, reg_number, full_name, email, is_verified)
SELECT id, '26RP00002', 'Demo Unverified Student', 'unverified@rp.ac.rw', FALSE FROM colleges WHERE code = 'RP-KIGALI';

INSERT INTO tools (name) VALUES ('Cloud IDE'), ('ArchiCAD');
