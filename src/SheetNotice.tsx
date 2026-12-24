/** Aviso de que o Google não respondeu e a tela usa a última leitura guardada da planilha. */
export default function SheetNotice({savedAt,extra=''}:{savedAt?:string;extra?:string}){
 if(!savedAt)return null;
 const when=new Date(savedAt);
 return <p className="notice" style={{background:'#fff4d6',borderColor:'#e5c36a',color:'#5c3d00'}} role="status">O Google não está respondendo. Esta tela usa a planilha lida em {when.toLocaleDateString('pt-BR')} às {when.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}.{extra&&' '+extra}</p>;
}
