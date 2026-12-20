import unittest
from unittest.mock import patch

import common as c
from robo4_publicar import duplicado


class GeocodificacaoTest(unittest.TestCase):
    def buscar(self, rua, bairro, respostas):
        with patch.object(c.time, 'sleep'), patch.object(c, '_linhas_pjf', return_value=[]), patch.object(c, 'http', return_value=respostas):
            return c.geocodificar_info(rua, bairro)

    @staticmethod
    def candidato(nome, bairro, lat=-21.76, lon=-43.35, categoria='highway'):
        return dict(name=nome, address={'suburb': bairro}, category=categoria,
                    addresstype='residential', lat=lat, lon=lon)

    def test_descarta_rua_diferente_e_setor_errado(self):
        candidatos = [self.candidato('Avenida Brasil', 'Centro'),
                      self.candidato('Rua Xisto', 'Industrial'),
                      self.candidato('Rua Xisto', 'Centro', lat=-21.764)]
        self.assertEqual(self.buscar('Rua Xisto', 'Centro', candidatos)['lat'], -21.764)

    def test_mesma_rua_sem_bairro_confirmado_nao_inventa_bairro(self):
        info = self.buscar('Rua Xisto', 'Centro', [self.candidato('Rua Xisto', 'Industrial')])
        self.assertEqual(info['bairro'], 'Juiz de Fora')
        self.assertIn('trecho não confirmado', info['rotulo'])

    def test_rejeita_mesmo_nome_quando_fora_de_JF_ou_nao_e_via(self):
        candidatos = [self.candidato('Rua Xisto', 'Centro', categoria='amenity'),
                      self.candidato('Rua Xisto', 'Centro', lat=-22.5)]
        self.assertIsNone(self.buscar('Rua Xisto', 'Centro', candidatos))

    def test_jk_com_ou_sem_trecho_informado(self):
        with patch.object(c, 'http') as http:
            info = c.geocodificar_info('Avenida JK', 'Juiz de Fora')
            self.assertEqual((info['lat'], info['lon']), c._VIAS_SEM_TRECHO['juscelino kubitschek'])
            self.assertEqual(info['bairro'], 'Juiz de Fora')
            for bairro in ('Industrial', 'Cidade do Sol', 'Jóquei Clube I'):
                result = c.geocodificar_info('Av. Presidente Juscelino Kubitschek', bairro)
                self.assertEqual(result['bairro'], bairro)
                self.assertTrue(result['aproximado'])
                self.assertTrue(c.ponto_em_jf(result['lat'], result['lon']))
            http.assert_not_called()

    def test_jk_nao_vira_a_japiassu_e_nao_perde_referencia_a_joquei(self):
        analise = {'rua': 'Av. Paulo Japiassu Coelho', 'bairro': 'Jardim Glória',
                   'descricao': 'Alagamento na avenida JK.'}
        self.assertEqual(c.local_do_relato(analise), ('Avenida JK', '', ''))
        self.assertIn('trecho não confirmado', c.geocodificar_info(*c.local_do_relato(analise))['rotulo'])
        analise = {'rua': 'Av. Presidente Juscelino Kubitschek', 'descricao': 'Alagamento na Avenida JK perto do Jóquei.'}
        self.assertEqual(c.geocodificar_info(*c.local_do_relato(analise))['bairro'], 'Jóquei Clube I')

    def test_rodovia_com_referencia_nao_volta_ao_centro(self):
        local = c.geocodificar_info('BR-267', 'Jardim Esperança', 'Rua João Pires de Almeida')
        self.assertEqual((local['lat'], local['lon']), c._TREVO_CAETE)
        self.assertIn('trecho não confirmado', c.geocodificar_info('BR-267', 'Jardim Esperança', 'km 128')['rotulo'])
        self.assertIsNotNone(c.geocodificar_info('BR-267', ''))  # regra existente para via sem trecho citado

    def test_trevo_nao_vira_centroide_do_bairro_caete(self):
        analise = {'bairro': 'Caeté', 'descricao': 'Enxurrada no trevo do Caeté.'}
        self.assertEqual(c.geocodificar_info(*c.local_do_relato(analise))['bairro'], 'Jardim Esperança')

    def test_prioriza_o_cruzamento_e_nao_mistura_duas_ruas(self):
        analise = {'rua': 'Avenida Brasil / Avenida Rio Branco', 'bairro': 'Centro',
                   'descricao': 'Alagamento na Avenida Rio Branco com a Rua das Andradas.'}
        self.assertEqual(c.local_do_relato(analise)[0], 'Avenida Rio Branco')
        ponto = c.geocodificar_info(*c.local_do_relato(analise))
        self.assertEqual((ponto['lat'], ponto['lon']), c._RIO_BRANCO_ANDRADAS)
        self.assertIsNone(c.geocodificar_info('Avenida Brasil / Largo', 'Centro'))

    def test_intersecao_generica_unica_com_geometria_em_jf(self):
        linhas = [[[-43.36, -21.76], [-43.34, -21.76]]]
        alvos = [[[-43.35, -21.77], [-43.35, -21.75]]]
        with patch.object(c, '_linhas_pjf', side_effect=[linhas, alvos]):
            self.assertEqual(c._cruzamento('Rua Azul', 'Rua Verde'), (-21.76, -43.35))
        alvos.append([[-43.34, -21.77], [-43.34, -21.75]])
        with patch.object(c, '_linhas_pjf', side_effect=[linhas, alvos]):
            self.assertIsNone(c._cruzamento('Rua Azul', 'Rua Verde'))

    def test_no_eixo_da_uniao_industria_mesmo_sem_trecho(self):
        info = c.geocodificar_info('Estrada União e Indústria', 'Juiz de Fora')
        self.assertEqual((info['lat'], info['lon']), c._VIAS_SEM_TRECHO['uniao industria'])
        self.assertIn('trecho não confirmado', info['rotulo'])

    def test_pin_aproximado_da_mesma_via_nao_vira_duplicata_automaticamente(self):
        existente = dict(kind='alagamento', street='Avenida JK', neighborhood='Juiz de Fora', lat=-21.72, lng=-43.4)
        self.assertFalse(duplicado([existente], 'Avenida JK', 'Juiz de Fora', 'alagamento', -21.72, -43.4, trecho_incerto=True))

    def test_bairro_explicito_sem_rua_continua_visivel(self):
        with patch.object(c, 'http') as http:
            self.assertIn('bairro Granbery', c.geocodificar_info('', 'Granbery')['rotulo'])
            http.assert_not_called()


if __name__ == '__main__':
    unittest.main()
