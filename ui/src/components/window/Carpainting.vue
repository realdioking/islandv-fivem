<template>
    <div class="container-fluid">
        <div class="row">
            <div class="col-lg-12 d-flex">
                <div class="col-lg-2 d-flex flex-column mechanic_pos" id="sidebarRight" role="navigation">
                    <div class="d-flex core_btn_close_bg">
                        <button @click="close()" class="core_btn_close"><i @click="close()" class="fas fa-times core_btn_icon_close"></i></button>
                    </div>
                    <div class="mechanic_sidebar sidebar-nav">
                        <div class="mechanic_title">Mechaniker</div>
                        <div class="mechanic_content">

                            <div class="mechanic_content_title">Lackieren</div>
                            <div class="row mechanic_selection">
                                <div class="col-lg-3 mechanic_center">
                                    <button @click="left()" class="mechanic_btn_null mechanic_side_arrow_l"><i @click="left()"
                                            class="fas fa-chevron-left mechanic_icon_size_menu"></i></button>
                                </div>
                                <div class="col-lg-6 mechanic_center mechanic_side_selection">
                                    {{ this.primary ? "Primär" : "Sekundär" }}</div>
                                <div class="col-lg-3 mechanic_center">
                                    <button @click="right()"
                                        class="mechanic_btn_null mechanic_side_arrow_r"><i @click="right()"
                                            class="fas fa-chevron-right mechanic_icon_size_menu"></i></button>
                                </div>
                            </div>

                            <div class="mechanic_btn_pre">
                                <button @click="paintVeh(0)" class="d-flex mechanic_btn_color mechanic_c0"></button>
                                <button @click="paintVeh(1)" class="d-flex mechanic_btn_color mechanic_c1"></button>
                                <button @click="paintVeh(2)" class="d-flex mechanic_btn_color mechanic_c2"></button>
                                <button @click="paintVeh(3)" class="d-flex mechanic_btn_color mechanic_c3"></button>
                                <button @click="paintVeh(4)" class="d-flex mechanic_btn_color mechanic_c4"></button>
                                <button @click="paintVeh(5)" class="d-flex mechanic_btn_color mechanic_c5"></button>
                                <button @click="paintVeh(6)" class="d-flex mechanic_btn_color mechanic_c6"></button>
                                <button @click="paintVeh(7)" class="d-flex mechanic_btn_color mechanic_c7"></button>
                                <button @click="paintVeh(8)" class="d-flex mechanic_btn_color mechanic_c8"></button>
                                <button @click="paintVeh(9)" class="d-flex mechanic_btn_color mechanic_c9"></button>
                                <button @click="paintVeh(10)" class="d-flex mechanic_btn_color mechanic_c10"></button>
                                <button @click="paintVeh(11)" class="d-flex mechanic_btn_color mechanic_c11"></button>
                                <button @click="paintVeh(12)" class="d-flex mechanic_btn_color mechanic_c12"></button>
                                <button @click="paintVeh(13)" class="d-flex mechanic_btn_color mechanic_c13"></button>
                                <button @click="paintVeh(14)" class="d-flex mechanic_btn_color mechanic_c14"></button>
                                <button @click="paintVeh(15)" class="d-flex mechanic_btn_color mechanic_c15"></button>
                                <button @click="paintVeh(16)" class="d-flex mechanic_btn_color mechanic_c16"></button>
                                <button @click="paintVeh(17)" class="d-flex mechanic_btn_color mechanic_c17"></button>
                                <button @click="paintVeh(18)" class="d-flex mechanic_btn_color mechanic_c18"></button>
                                <button @click="paintVeh(19)" class="d-flex mechanic_btn_color mechanic_c19"></button>
                                <button @click="paintVeh(20)" class="d-flex mechanic_btn_color mechanic_c20"></button>
                                <button @click="paintVeh(21)" class="d-flex mechanic_btn_color mechanic_c21"></button>            
                                <button @click="paintVeh(22)" class="d-flex mechanic_btn_color mechanic_c22"></button>
                                <button @click="paintVeh(23)" class="d-flex mechanic_btn_color mechanic_c23"></button>
                                <button @click="paintVeh(24)" class="d-flex mechanic_btn_color mechanic_c24"></button>
                                <button @click="paintVeh(25)" class="d-flex mechanic_btn_color mechanic_c25"></button>
                                <button @click="paintVeh(26)" class="d-flex mechanic_btn_color mechanic_c26"></button>
                                <button @click="paintVeh(27)" class="d-flex mechanic_btn_color mechanic_c27"></button>
                                <button @click="paintVeh(28)" class="d-flex mechanic_btn_color mechanic_c28"></button>
                                <button @click="paintVeh(29)" class="d-flex mechanic_btn_color mechanic_c29"></button>
                                <button @click="paintVeh(30)" class="d-flex mechanic_btn_color mechanic_c30"></button>
                                <button @click="paintVeh(31)" class="d-flex mechanic_btn_color mechanic_c31"></button>
                                <button @click="paintVeh(32)" class="d-flex mechanic_btn_color mechanic_c32"></button>
                                <button @click="paintVeh(33)" class="d-flex mechanic_btn_color mechanic_c33"></button>
                                <button @click="paintVeh(34)" class="d-flex mechanic_btn_color mechanic_c34"></button>
                                <button @click="paintVeh(35)" class="d-flex mechanic_btn_color mechanic_c35"></button>
                                <button @click="paintVeh(36)" class="d-flex mechanic_btn_color mechanic_c36"></button>
                                <button @click="paintVeh(37)" class="d-flex mechanic_btn_color mechanic_c37"></button>
                                <button @click="paintVeh(38)" class="d-flex mechanic_btn_color mechanic_c38"></button>
                                <button @click="paintVeh(39)" class="d-flex mechanic_btn_color mechanic_c39"></button>
                                <button @click="paintVeh(40)" class="d-flex mechanic_btn_color mechanic_c40"></button>
                                <button @click="paintVeh(41)" class="d-flex mechanic_btn_color mechanic_c41"></button>
                                <button @click="paintVeh(42)" class="d-flex mechanic_btn_color mechanic_c42"></button>
                                <button @click="paintVeh(43)" class="d-flex mechanic_btn_color mechanic_c43"></button>
                                <button @click="paintVeh(44)" class="d-flex mechanic_btn_color mechanic_c44"></button>
                                <button @click="paintVeh(45)" class="d-flex mechanic_btn_color mechanic_c45"></button>
                                <button @click="paintVeh(46)" class="d-flex mechanic_btn_color mechanic_c46"></button>
                                <button @click="paintVeh(47)" class="d-flex mechanic_btn_color mechanic_c47"></button>
                                <button @click="paintVeh(48)" class="d-flex mechanic_btn_color mechanic_c48"></button>
                                <button @click="paintVeh(49)" class="d-flex mechanic_btn_color mechanic_c49"></button>
                                <button @click="paintVeh(50)" class="d-flex mechanic_btn_color mechanic_c50"></button>
                                <button @click="paintVeh(51)" class="d-flex mechanic_btn_color mechanic_c51"></button>
                                <button @click="paintVeh(52)" class="d-flex mechanic_btn_color mechanic_c52"></button>
                                <button @click="paintVeh(53)" class="d-flex mechanic_btn_color mechanic_c53"></button>
                                <button @click="paintVeh(54)" class="d-flex mechanic_btn_color mechanic_c54"></button>
                                <button @click="paintVeh(55)" class="d-flex mechanic_btn_color mechanic_c55"></button>
                                <button @click="paintVeh(56)" class="d-flex mechanic_btn_color mechanic_c56"></button>
                                <button @click="paintVeh(57)" class="d-flex mechanic_btn_color mechanic_c57"></button>
                                <button @click="paintVeh(58)" class="d-flex mechanic_btn_color mechanic_c58"></button>
                                <button @click="paintVeh(59)" class="d-flex mechanic_btn_color mechanic_c59"></button>
                                <button @click="paintVeh(60)" class="d-flex mechanic_btn_color mechanic_c60"></button>
                                <button @click="paintVeh(61)" class="d-flex mechanic_btn_color mechanic_c61"></button>
                                <button @click="paintVeh(62)" class="d-flex mechanic_btn_color mechanic_c62"></button>
                                <button @click="paintVeh(63)" class="d-flex mechanic_btn_color mechanic_c63"></button>
                                <button @click="paintVeh(64)" class="d-flex mechanic_btn_color mechanic_c64"></button>
                                <button @click="paintVeh(65)" class="d-flex mechanic_btn_color mechanic_c65"></button>
                                <button @click="paintVeh(66)" class="d-flex mechanic_btn_color mechanic_c66"></button>
                                <button @click="paintVeh(67)" class="d-flex mechanic_btn_color mechanic_c67"></button>
                                <button @click="paintVeh(68)" class="d-flex mechanic_btn_color mechanic_c68"></button>
                                <button @click="paintVeh(69)" class="d-flex mechanic_btn_color mechanic_c69"></button>
                                <button @click="paintVeh(70)" class="d-flex mechanic_btn_color mechanic_c70"></button>
                                <button @click="paintVeh(71)" class="d-flex mechanic_btn_color mechanic_c71"></button>
                                <button @click="paintVeh(72)" class="d-flex mechanic_btn_color mechanic_c72"></button>
                                <button @click="paintVeh(73)" class="d-flex mechanic_btn_color mechanic_c73"></button>
                                <button @click="paintVeh(74)" class="d-flex mechanic_btn_color mechanic_c74"></button>
                                <button @click="paintVeh(75)" class="d-flex mechanic_btn_color mechanic_c75"></button>
                                <button @click="paintVeh(76)" class="d-flex mechanic_btn_color mechanic_c76"></button>
                                <button @click="paintVeh(77)" class="d-flex mechanic_btn_color mechanic_c77"></button>
                                <button @click="paintVeh(78)" class="d-flex mechanic_btn_color mechanic_c78"></button>
                                <button @click="paintVeh(79)" class="d-flex mechanic_btn_color mechanic_c79"></button>
                                <button @click="paintVeh(80)" class="d-flex mechanic_btn_color mechanic_c80"></button>
                                <button @click="paintVeh(81)" class="d-flex mechanic_btn_color mechanic_c81"></button>
                                <button @click="paintVeh(82)" class="d-flex mechanic_btn_color mechanic_c82"></button>
                                <button @click="paintVeh(83)" class="d-flex mechanic_btn_color mechanic_c83"></button>
                                <button @click="paintVeh(84)" class="d-flex mechanic_btn_color mechanic_c84"></button>
                                <button @click="paintVeh(85)" class="d-flex mechanic_btn_color mechanic_c85"></button>
                                <button @click="paintVeh(86)" class="d-flex mechanic_btn_color mechanic_c86"></button>
                                <button @click="paintVeh(87)" class="d-flex mechanic_btn_color mechanic_c87"></button>
                                <button @click="paintVeh(88)" class="d-flex mechanic_btn_color mechanic_c88"></button>
                                <button @click="paintVeh(89)" class="d-flex mechanic_btn_color mechanic_c89"></button>
                                <button @click="paintVeh(90)" class="d-flex mechanic_btn_color mechanic_c90"></button>
                                <button @click="paintVeh(91)" class="d-flex mechanic_btn_color mechanic_c91"></button>
                                <button @click="paintVeh(92)" class="d-flex mechanic_btn_color mechanic_c92"></button>
                                <button @click="paintVeh(93)" class="d-flex mechanic_btn_color mechanic_c93"></button>
                                <button @click="paintVeh(94)" class="d-flex mechanic_btn_color mechanic_c94"></button>
                                <button @click="paintVeh(95)" class="d-flex mechanic_btn_color mechanic_c95"></button>
                                <button @click="paintVeh(96)" class="d-flex mechanic_btn_color mechanic_c96"></button>
                                <button @click="paintVeh(97)" class="d-flex mechanic_btn_color mechanic_c97"></button>
                                <button @click="paintVeh(98)" class="d-flex mechanic_btn_color mechanic_c98"></button>
                                <button @click="paintVeh(99)" class="d-flex mechanic_btn_color mechanic_c99"></button>
                                <button @click="paintVeh(100)" class="d-flex mechanic_btn_color mechanic_c100"></button>
                                <button @click="paintVeh(101)" class="d-flex mechanic_btn_color mechanic_c101"></button>
                                <button @click="paintVeh(102)" class="d-flex mechanic_btn_color mechanic_c102"></button>
                                <button @click="paintVeh(103)" class="d-flex mechanic_btn_color mechanic_c103"></button>
                                <button @click="paintVeh(104)" class="d-flex mechanic_btn_color mechanic_c104"></button>
                                <button @click="paintVeh(105)" class="d-flex mechanic_btn_color mechanic_c105"></button>
                                <button @click="paintVeh(106)" class="d-flex mechanic_btn_color mechanic_c106"></button>
                                <button @click="paintVeh(107)" class="d-flex mechanic_btn_color mechanic_c107"></button>
                                <button @click="paintVeh(108)" class="d-flex mechanic_btn_color mechanic_c108"></button>
                                <button @click="paintVeh(109)" class="d-flex mechanic_btn_color mechanic_c109"></button>
                                <button @click="paintVeh(110)" class="d-flex mechanic_btn_color mechanic_c110"></button>
                                <button @click="paintVeh(111)" class="d-flex mechanic_btn_color mechanic_c111"></button>
                                <button @click="paintVeh(112)" class="d-flex mechanic_btn_color mechanic_c112"></button>
                                <button @click="paintVeh(113)" class="d-flex mechanic_btn_color mechanic_c113"></button>
                                <button @click="paintVeh(114)" class="d-flex mechanic_btn_color mechanic_c114"></button>
                                <button @click="paintVeh(115)" class="d-flex mechanic_btn_color mechanic_c115"></button>
                                <button @click="paintVeh(116)" class="d-flex mechanic_btn_color mechanic_c116"></button>
                                <button @click="paintVeh(117)" class="d-flex mechanic_btn_color mechanic_c117"></button>
                                <button @click="paintVeh(118)" class="d-flex mechanic_btn_color mechanic_c118"></button>
                                <button @click="paintVeh(119)" class="d-flex mechanic_btn_color mechanic_c119"></button>
                                <button @click="paintVeh(120)" class="d-flex mechanic_btn_color mechanic_c120"></button>
                                <button @click="paintVeh(121)" class="d-flex mechanic_btn_color mechanic_c121"></button>
                                <button @click="paintVeh(122)" class="d-flex mechanic_btn_color mechanic_c122"></button>
                                <button @click="paintVeh(123)" class="d-flex mechanic_btn_color mechanic_c123"></button>
                                <button @click="paintVeh(124)" class="d-flex mechanic_btn_color mechanic_c124"></button>
                                <button @click="paintVeh(125)" class="d-flex mechanic_btn_color mechanic_c125"></button>
                                <button @click="paintVeh(126)" class="d-flex mechanic_btn_color mechanic_c126"></button>
                                <button @click="paintVeh(127)" class="d-flex mechanic_btn_color mechanic_c127"></button>
                                <button @click="paintVeh(128)" class="d-flex mechanic_btn_color mechanic_c128"></button>
                                <button @click="paintVeh(129)" class="d-flex mechanic_btn_color mechanic_c129"></button>
                                <button @click="paintVeh(130)" class="d-flex mechanic_btn_color mechanic_c130"></button>
                                <button @click="paintVeh(131)" class="d-flex mechanic_btn_color mechanic_c131"></button>
                                <button @click="paintVeh(132)" class="d-flex mechanic_btn_color mechanic_c132"></button>
                                <button @click="paintVeh(133)" class="d-flex mechanic_btn_color mechanic_c133"></button>
                                <button @click="paintVeh(134)" class="d-flex mechanic_btn_color mechanic_c134"></button>
                                <button @click="paintVeh(135)" class="d-flex mechanic_btn_color mechanic_c135"></button>
                                <button @click="paintVeh(136)" class="d-flex mechanic_btn_color mechanic_c136"></button>
                                <button @click="paintVeh(137)" class="d-flex mechanic_btn_color mechanic_c137"></button>
                                <button @click="paintVeh(138)" class="d-flex mechanic_btn_color mechanic_c138"></button>
                                <button @click="paintVeh(139)" class="d-flex mechanic_btn_color mechanic_c139"></button>
                                <button @click="paintVeh(140)" class="d-flex mechanic_btn_color mechanic_c140"></button>
                                <button @click="paintVeh(141)" class="d-flex mechanic_btn_color mechanic_c141"></button>
                                <button @click="paintVeh(142)" class="d-flex mechanic_btn_color mechanic_c142"></button>
                                <button @click="paintVeh(143)" class="d-flex mechanic_btn_color mechanic_c143"></button>
                                <button @click="paintVeh(144)" class="d-flex mechanic_btn_color mechanic_c144"></button>
                                <button @click="paintVeh(145)" class="d-flex mechanic_btn_color mechanic_c145"></button>
                                <button @click="paintVeh(146)" class="d-flex mechanic_btn_color mechanic_c146"></button>
                                <button @click="paintVeh(147)" class="d-flex mechanic_btn_color mechanic_c147"></button>
                                <button @click="paintVeh(148)" class="d-flex mechanic_btn_color mechanic_c148"></button>
                                <button @click="paintVeh(149)" class="d-flex mechanic_btn_color mechanic_c149"></button>
                                <button @click="paintVeh(150)" class="d-flex mechanic_btn_color mechanic_c150"></button>
                                <button @click="paintVeh(151)" class="d-flex mechanic_btn_color mechanic_c151"></button>
                                <button @click="paintVeh(152)" class="d-flex mechanic_btn_color mechanic_c152"></button>
                                <button @click="paintVeh(153)" class="d-flex mechanic_btn_color mechanic_c153"></button>
                                <button @click="paintVeh(154)" class="d-flex mechanic_btn_color mechanic_c154"></button>
                                <button @click="paintVeh(155)" class="d-flex mechanic_btn_color mechanic_c155"></button>
                                <button @click="paintVeh(156)" class="d-flex mechanic_btn_color mechanic_c156"></button>
                                <button @click="paintVeh(157)" class="d-flex mechanic_btn_color mechanic_c157"></button>
                                <button @click="paintVeh(158)" class="d-flex mechanic_btn_color mechanic_c158"></button>
                                <button @click="paintVeh(159)" class="d-flex mechanic_btn_color mechanic_c159"></button>
                            </div>
                        </div>
                    </div>
                    <div class="d-flex flex-column">
                        <div class="d-flex mechanic_price">
                            <div class="d-flex flex-row mechanic_price_l flex-fill">Primärfarbe</div>
                            <div class="d-flex mechanic_price_r">{{ this.primaryColor }}</div>
                        </div>
                        <div class="d-flex mechanic_price">
                            <div class="d-flex flex-row mechanic_price_l flex-fill">Sekundärfarbe</div>
                            <div class="d-flex mechanic_price_r">{{ this.secondaryColor }}</div>
                        </div>
                        <div class="d-flex"><button type="button" class="btn mechanic_btn" @click="setPaint()">Fahrzeug lackieren</button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Carpainting",
        props: {
            data: String
        },
        data() {
            return {
                primary: true,
                primaryColor: 0,
                secondaryColor: 0,
            }
        },
        methods: {
            paintVeh: function (color) {
                if(this.primary){
                    this.primaryColor = color;
                } else {
                    this.secondaryColor = color;
                }
                mp.trigger("paintVeh_setColor", this.primaryColor, this.secondaryColor)
            },
            right: function(){
                this.primary = !this.primary
            },
            left: function(){
                this.primary = !this.primary
            },
            close: function(){
                mp.trigger("paintVeh_close")
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            setPaint: function(){
                mp.trigger("paintVeh_setPaint", this.primaryColor, this.secondaryColor)
                mp.trigger("paintVeh_close")
                mp.trigger("mouse_set", false)
                this.dismiss()
            }
        },
        mounted: function () {
           
        },
    });
</script>

<style scoped src="../../style/carpainting.css"></style>